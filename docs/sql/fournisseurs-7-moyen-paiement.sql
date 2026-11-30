-- ============================================================================
-- Fournisseurs — le paiement suit le MOYEN DE PAIEMENT INITIAL de l'acheteur (comme les vendeurs partenaires).
--
-- Un fournisseur peut choisir « Wave », « Orange Money » ou « Les deux » (valeur 'both'), avec le même numéro.
--   * « Les deux » : il est payé par le moyen que l'acheteur a utilisé (Wave si l'acheteur a payé par Wave, Orange Money sinon).
--     Moyen de l'acheteur inconnu : Wave.
--   * Un seul moyen : il est toujours payé par celui-là, quel que soit le moyen de l'acheteur.
-- Les vendeurs partenaires fonctionnent déjà ainsi (ezial_private.payout_provider_for_sale) : rien à changer pour eux.
-- Non destructif : la contrainte accepte une valeur de plus ; seules les fonctions de versement sont remplacées (corps identiques sauf le choix du moyen).
-- Prérequis : fournisseurs-5-versements.sql. Retour arrière : fournisseurs-7-moyen-paiement-retour.sql.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.supplier_payouts') is null then
    raise exception 'fournisseurs-5-versements.sql doit être exécuté avant : rien n''a été modifié.';
  end if;
end $$;

alter table public.suppliers drop constraint if exists suppliers_provider_check;
alter table public.suppliers add constraint suppliers_provider_check check (preferred_payment_provider is null or preferred_payment_provider in ('wave', 'orange_money', 'both'));

-- Moyen de paiement du fournisseur pour UNE commande.
create or replace function ezial_private.supplier_provider_for_order(p_supplier uuid, p_order uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case su.preferred_payment_provider
    when 'wave' then 'wave'
    when 'orange_money' then 'orange_money'
    when 'both' then coalesce(
      (select pt.provider from public.payment_transactions pt where pt.order_id = p_order and pt.status = 'confirmed' and pt.provider in ('wave', 'orange_money') limit 1),
      (select o.payment_method from public.orders o where o.id = p_order and o.payment_method in ('wave', 'orange_money')),
      'wave')
    else 'manual' end
    from public.suppliers su where su.id = p_supplier;
$$;
revoke all on function ezial_private.supplier_provider_for_order(uuid, uuid) from public, anon, authenticated;

create or replace function ezial_private.supplier_payout_auto_ok(p_supplier uuid, p_provider text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(s.auto_payments_enabled, false)
     and ((p_provider = 'orange_money' and coalesce(s.orange_payouts_enabled, false)) or (p_provider = 'wave' and coalesce(s.wave_payouts_enabled, false)))
     and coalesce(su.auto_payments_enabled, false) and su.is_active and su.preferred_payment_provider in (p_provider, 'both')
     and su.payment_verified_at is not null and su.payment_phone is not null and nullif(btrim(su.payment_beneficiary_name), '') is not null
    from public.supplier_automation_settings s, public.suppliers su where s.id and su.id = p_supplier;
$$;
revoke all on function ezial_private.supplier_payout_auto_ok(uuid, text) from public, anon, authenticated;

create or replace function ezial_private.create_supplier_payout(p_request_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.supplier_requests; su public.suppliers; v_block text[]; v_amount integer; v_id uuid; v_provider text; v_ref text; v_auto boolean;
begin
  select * into r from public.supplier_requests where id = p_request_id for update;
  if r.id is null then return null; end if;
  v_block := ezial_private.supplier_payout_blockers(r.id);
  if coalesce(array_length(v_block, 1), 0) > 0 then
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_blocked:' || r.id || ':' || md5(array_to_string(v_block, '|')), r.id, r.order_id,
      jsonb_build_object('reference', r.reference, 'supplierName', r.supplier_name, 'reasons', to_jsonb(v_block)));
    return null;
  end if;
  select * into su from public.suppliers where id = r.supplier_id;
  v_amount := ezial_private.supplier_payout_amount(r.id);
  v_provider := coalesce(ezial_private.supplier_provider_for_order(r.supplier_id, r.order_id), 'manual');
  v_ref := 'SP-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, recipient_phone, beneficiary_name, idempotency_key)
  values (v_ref, r.id, r.order_id, r.supplier_id, v_amount, v_provider, su.payment_phone, su.payment_beneficiary_name, 'supplier-payout:' || r.id || ':' || ((select count(*) from public.supplier_payouts x where x.supplier_request_id = r.id) + 1))
  returning id into v_id;
  perform ezial_private.payout_event(v_id, 'created', null, jsonb_build_object('amount', v_amount, 'provider', v_provider, 'choice', su.preferred_payment_provider));
  v_auto := v_provider <> 'manual' and ezial_private.supplier_payout_auto_ok(r.supplier_id, v_provider);
  if v_auto then
    update public.supplier_payouts set status = 'authorized', mode = 'automatic', authorized_at = now() where id = v_id;
    perform ezial_private.payout_event(v_id, 'auto_authorized', null, '{}'::jsonb);
  else
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_manual:' || v_id, r.id, r.order_id,
      jsonb_build_object('reference', r.reference, 'supplierName', r.supplier_name, 'amount', v_amount, 'payoutId', v_id, 'provider', v_provider, 'action', 'À payer manuellement ou à autoriser'));
  end if;
  return v_id;
exception when unique_violation then
  return null;
end; $$;
revoke all on function ezial_private.create_supplier_payout(uuid) from public, anon, authenticated;

create or replace function public.admin_authorize_supplier_payout(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts; su public.suppliers;
begin
  perform ezial_private.assert_admin();
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status <> 'pending_authorization' then raise exception 'Versement introuvable ou déjà traité.' using errcode = 'P0001'; end if;
  if p.provider = 'manual' then raise exception 'Ce fournisseur se paie à la main : utilisez « Enregistrer le paiement manuel ».' using errcode = 'P0001'; end if;
  select * into su from public.suppliers where id = p.supplier_id;
  if su.payment_verified_at is null or su.payment_phone is null or su.preferred_payment_provider not in (p.provider, 'both') then
    raise exception 'Coordonnées de paiement du fournisseur non vérifiées.' using errcode = 'P0001';
  end if;
  update public.supplier_payouts set status = 'authorized', mode = 'automatic', authorized_at = now(), authorized_by = (select auth.uid()) where id = p.id;
  perform ezial_private.payout_event(p.id, 'authorized', (select auth.uid()), '{}'::jsonb);
end; $$;
revoke all on function public.admin_authorize_supplier_payout(uuid) from public, anon;
grant execute on function public.admin_authorize_supplier_payout(uuid) to authenticated;

commit;

-- Vérification (4 lignes « ok » à true) :
select 'contrainte « les deux »' as controle, pg_get_constraintdef((select oid from pg_constraint where conname = 'suppliers_provider_check' and conrelid = 'public.suppliers'::regclass)) like '%both%' as ok
union all select 'moyen choisi par commande', to_regprocedure('ezial_private.supplier_provider_for_order(uuid,uuid)') is not null
union all select 'versement suit le moyen de l''acheteur', position('supplier_provider_for_order' in pg_get_functiondef('ezial_private.create_supplier_payout(uuid)'::regprocedure)) > 0
union all select 'fonctions fermées au public', not has_function_privilege('anon', 'ezial_private.supplier_provider_for_order(uuid,uuid)', 'execute');

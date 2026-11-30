-- Retour arrière de fournisseurs-7-moyen-paiement.sql. Refusé si un fournisseur est réglé sur « Les deux ».
begin;
do $$
begin
  if exists (select 1 from public.suppliers where preferred_payment_provider = 'both') then
    raise exception 'Retour arrière refusé : des fournisseurs sont réglés sur « Les deux » (rien n''a été modifié).';
  end if;
end $$;
alter table public.suppliers drop constraint if exists suppliers_provider_check;
alter table public.suppliers add constraint suppliers_provider_check check (preferred_payment_provider is null or preferred_payment_provider in ('wave', 'orange_money'));
create or replace function ezial_private.supplier_payout_auto_ok(p_supplier uuid, p_provider text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(s.auto_payments_enabled, false)
     and ((p_provider = 'orange_money' and coalesce(s.orange_payouts_enabled, false)) or (p_provider = 'wave' and coalesce(s.wave_payouts_enabled, false)))
     and coalesce(su.auto_payments_enabled, false) and su.is_active and su.preferred_payment_provider = p_provider
     and su.payment_verified_at is not null and su.payment_phone is not null and nullif(btrim(su.payment_beneficiary_name), '') is not null
    from public.supplier_automation_settings s, public.suppliers su where s.id and su.id = p_supplier;
$$;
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
  v_provider := coalesce(su.preferred_payment_provider, 'manual');
  v_ref := 'SP-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, recipient_phone, beneficiary_name, idempotency_key)
  values (v_ref, r.id, r.order_id, r.supplier_id, v_amount, v_provider, su.payment_phone, su.payment_beneficiary_name, 'supplier-payout:' || r.id || ':' || ((select count(*) from public.supplier_payouts x where x.supplier_request_id = r.id) + 1))
  returning id into v_id;
  perform ezial_private.payout_event(v_id, 'created', null, jsonb_build_object('amount', v_amount, 'provider', v_provider));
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
create or replace function public.admin_authorize_supplier_payout(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts; su public.suppliers;
begin
  perform ezial_private.assert_admin();
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status <> 'pending_authorization' then raise exception 'Versement introuvable ou déjà traité.' using errcode = 'P0001'; end if;
  if p.provider = 'manual' then raise exception 'Ce fournisseur se paie à la main : utilisez « Enregistrer le paiement manuel ».' using errcode = 'P0001'; end if;
  select * into su from public.suppliers where id = p.supplier_id;
  if su.payment_verified_at is null or su.payment_phone is null or su.preferred_payment_provider is distinct from p.provider then
    raise exception 'Coordonnées de paiement du fournisseur non vérifiées.' using errcode = 'P0001';
  end if;
  update public.supplier_payouts set status = 'authorized', mode = 'automatic', authorized_at = now(), authorized_by = (select auth.uid()) where id = p.id;
  perform ezial_private.payout_event(p.id, 'authorized', (select auth.uid()), '{}'::jsonb);
end; $$;
drop function if exists ezial_private.supplier_provider_for_order(uuid, uuid);
commit;

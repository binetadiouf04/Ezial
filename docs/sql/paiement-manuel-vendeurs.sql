-- Paiement manuel des vendeuses depuis l'administration (17 déc. 2026).
-- Constat (essai de la personne, boutique tiassbrand, 23 FCFA) : « Enregistrer un versement » refusait le montant (reste dû 0) parce
-- que le versement automatique prévu était déjà décompté ; et un versement manuel libre ne règle aucune vente (risque de double
-- versement quand les versements automatiques reviennent). Nouveau : un paiement manuel RÈGLE les ventes disponibles et les
-- versements prévus de la boutique, avec les mêmes écritures que l'automatique (ventes « versées », ligne « versé », notification).
--   * admin_sellers_owed()                : boutiques (hors officielle) à qui l'on doit de l'argent, comptes de réception validés ;
--   * admin_pay_shop_manually(boutique, moyen, référence, note) : règle tout ce qui est dû à la boutique, via le compte choisi ;
--     refuse si un envoi automatique est en cours (processing / unknown) : jamais de double versement.
-- Idempotent. Retour : paiement-manuel-vendeurs-retour.sql.
begin;
alter table public.seller_payouts add column if not exists manual_reference text;
alter table public.seller_payouts add column if not exists handled_by uuid;
alter table public.seller_payouts add column if not exists handled_note text;

create or replace function public.admin_sellers_owed() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.total desc, x.name) from (
    select sh.id as "shopId", sh.name,
      coalesce((select sum(st.net_amount) from public.seller_transactions st join public.order_shops os on os.id = st.order_shop_id join public.orders o on o.id = os.order_id
                 where st.shop_id = sh.id and st.type = 'sale' and st.status = 'available' and st.payout_id is null and o.payment_status = 'paid'), 0)::integer as available,
      coalesce((select sum(p.amount) from public.seller_payouts p where p.shop_id = sh.id and p.status in ('scheduled', 'blocked')), 0)::integer as scheduled,
      coalesce((select sum(p.amount) from public.seller_payouts p where p.shop_id = sh.id and p.status in ('processing', 'unknown')), 0)::integer as "inProgress",
      (coalesce((select sum(st.net_amount) from public.seller_transactions st join public.order_shops os on os.id = st.order_shop_id join public.orders o on o.id = os.order_id
                 where st.shop_id = sh.id and st.type = 'sale' and st.status = 'available' and st.payout_id is null and o.payment_status = 'paid'), 0)
        + coalesce((select sum(p.amount) from public.seller_payouts p where p.shop_id = sh.id and p.status in ('scheduled', 'blocked')), 0))::integer as total,
      coalesce((select jsonb_agg(jsonb_build_object('provider', m.provider, 'phone', m.phone, 'holder', m.holder_name) order by m.provider)
                  from public.seller_payout_methods m where m.shop_id = sh.id and m.status = 'approved'), '[]'::jsonb) as methods
    from public.shops sh where not sh.is_official) x
    where x.total > 0 or x."inProgress" > 0), '[]'::jsonb);
end $$;

create or replace function public.admin_pay_shop_manually(p_shop uuid, p_provider text, p_reference text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sh public.shops; m public.seller_payout_methods; r record; v_id uuid; v_rest integer; v_total integer := 0; v_ref text := btrim(coalesce(p_reference, ''));
  v_ids uuid[] := '{}';
begin
  perform ezial_private.assert_admin();
  if p_provider is null or p_provider not in ('wave', 'orange_money') then raise exception 'Moyen de paiement inconnu.' using errcode = 'P0001'; end if;
  if length(v_ref) < 4 then raise exception 'Indiquez la référence du paiement (identifiant de transaction Wave ou Orange Money).' using errcode = 'P0001'; end if;
  select * into sh from public.shops where id = p_shop for update;
  if sh.id is null then raise exception 'Boutique introuvable.' using errcode = 'P0001'; end if;
  if sh.is_official then raise exception 'La boutique officielle Ezial n''est jamais versée : l''argent est déjà chez Ezial.' using errcode = 'P0001'; end if;
  select * into m from public.seller_payout_methods where shop_id = p_shop and provider = p_provider and status = 'approved';
  if m.id is null then raise exception 'Cette boutique n''a pas de compte % validé.', case p_provider when 'wave' then 'Wave' else 'Orange Money' end using errcode = 'P0001'; end if;
  if exists (select 1 from public.seller_payouts where shop_id = p_shop and status in ('processing', 'unknown')) then
    raise exception 'Un envoi automatique est en cours pour cette boutique : attendez son résultat avant de payer à la main.' using errcode = 'P0001';
  end if;

  -- 1. versements automatiques prévus (jamais envoyés) : réglés à la main
  for r in select id, amount from public.seller_payouts where shop_id = p_shop and status in ('scheduled', 'blocked') order by created_at loop
    perform public.payouts_record_result(r.id, 'succeeded', v_ref, null);
    v_ids := v_ids || r.id; v_total := v_total + r.amount;
  end loop;

  -- 2. ventes disponibles pas encore rattachées à un versement
  select coalesce(sum(st.net_amount), 0)::integer into v_rest from public.seller_transactions st join public.order_shops os on os.id = st.order_shop_id join public.orders o on o.id = os.order_id
   where st.shop_id = p_shop and st.type = 'sale' and st.status = 'available' and st.payout_id is null and o.payment_status = 'paid';
  if v_rest > 0 then
    insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, idempotency_key, status, next_attempt_at)
    values (p_shop, m.id, p_provider, m.phone, v_rest, 'manual_' || replace(gen_random_uuid()::text, '-', ''), 'scheduled', now() + interval '100 years')
    returning id into v_id;
    update public.seller_transactions st set payout_id = v_id from public.order_shops os, public.orders o
     where st.shop_id = p_shop and st.type = 'sale' and st.status = 'available' and st.payout_id is null
       and os.id = st.order_shop_id and o.id = os.order_id and o.payment_status = 'paid';
    perform public.payouts_record_result(v_id, 'succeeded', v_ref, null);
    v_ids := v_ids || v_id; v_total := v_total + v_rest;
  end if;

  if v_total = 0 then raise exception 'Rien à verser à cette boutique.' using errcode = 'P0001'; end if;
  update public.seller_payouts set manual_reference = left(v_ref, 120), handled_by = (select auth.uid()), handled_note = left(p_note, 300), provider = p_provider where id = any(v_ids);
  perform ezial_private.audit('admin', 'seller_payout_manual', 'shop', p_shop, jsonb_build_object('amount', v_total, 'provider', p_provider, 'reference', left(v_ref, 120), 'payouts', v_ids));
  return jsonb_build_object('amount', v_total, 'provider', p_provider, 'payouts', to_jsonb(v_ids));
end $$;

revoke all on function public.admin_sellers_owed(), public.admin_pay_shop_manually(uuid, text, text, text) from public, anon;
grant execute on function public.admin_sellers_owed(), public.admin_pay_shop_manually(uuid, text, text, text) to authenticated;
commit;

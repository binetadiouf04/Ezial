-- « Commande retournée » (demande de la personne, 30 déc. 2026) : le livreur signale, l'administratrice décide de tout.
-- Aucun argent ne part d'ici : le remboursement est seulement PRÉPARÉ (Admin > Remboursements, où elle confirme l'envoi).
-- À exécuter après livreur-primes.sql. Idempotent.
create table if not exists public.order_returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id),
  was_delivered boolean not null,
  refund_amount integer not null default 0 check (refund_amount >= 0),
  refund_id uuid references public.customer_refunds(id),
  restocked boolean not null,
  to_recover boolean not null,
  driver_paid integer not null default 0 check (driver_paid >= 0),
  note text check (char_length(note) <= 300),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
alter table public.order_returns enable row level security;   -- aucune règle : lecture et écriture par les fonctions seulement
revoke all on public.order_returns from public, anon, authenticated;

-- Ce que le livreur signale arrive enfin à l'administration (avant : message gardé sur son téléphone seulement).
create or replace function public.driver_report_problem(p_mission_id uuid, p_phase text, p_shop_id uuid, p_reason text, p_comment text)
returns void language plpgsql security definer set search_path to '' as $$
declare m public.delivery_missions; o public.orders; v_reason text := nullif(btrim(left(coalesce(p_reason, ''), 80)), ''); v_comment text := nullif(btrim(left(coalesce(p_comment, ''), 300)), '');
begin
  select * into m from public.delivery_missions where id = p_mission_id for update;
  if m.id is null or m.driver_id is distinct from (select auth.uid()) or m.status = 'cancelled' then raise exception 'Mission introuvable.' using errcode = 'P0001'; end if;
  if v_reason is null or p_phase not in ('collection', 'delivery') then raise exception 'Choisissez un problème.' using errcode = 'P0001'; end if;
  if m.incident->>'reason' = v_reason and (m.incident->>'comment') is not distinct from v_comment and (m.incident->>'reportedAt')::timestamptz > now() - interval '10 minutes' then return; end if;
  select * into o from public.orders where id = m.order_id;
  update public.delivery_missions set updated_at = now(), incident = jsonb_strip_nulls(jsonb_build_object('phase', p_phase, 'shopId', p_shop_id, 'reason', v_reason, 'comment', v_comment, 'reportedAt', now())) where id = m.id;
  perform public.notify_admins('delivery_problem', coalesce((select p.first_name from public.profiles p where p.id = m.driver_id), 'Livreur') || ' signale : ' || v_reason
    || ', commande ' || right(o.order_number, 3) || coalesce(' (' || nullif(btrim(o.first_name), '') || ')', '') || coalesce('. « ' || v_comment || ' »', ''), '/pro/admin/commandes/' || o.id, o.id, null, m.id, null);
end $$;

-- Fiche commande : problème signalé, retour déjà enregistré, et les montants pour décider.
create or replace function public.admin_order_return_info(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare o public.orders; m public.delivery_missions; v_left integer;
begin
  perform ezial_private.assert_admin();
  select * into o from public.orders where id = p_order_id;
  if o.id is null then return null; end if;
  select * into m from public.delivery_missions where order_id = o.id and status <> 'cancelled' order by created_at desc limit 1;
  v_left := greatest(ezial_private.refundable_left(o.id), 0);
  return jsonb_build_object(
    'eligible', o.payment_status = 'paid' and (o.status in ('delivered', 'picked_up') or m.status = 'out_for_delivery')
      and not exists (select 1 from public.international_shipments s where s.order_id = o.id) and not exists (select 1 from public.order_returns r where r.order_id = o.id),
    'delivered', o.status in ('delivered', 'picked_up'), 'left', v_left,
    'itemsAmount', least(v_left, greatest(round(coalesce(o.products_subtotal, 0) - coalesce(o.discount_amount, 0))::integer, 0)),
    'driverGain', case when m.driver_id is not null then coalesce(m.driver_earning, 0) else 0 end,
    'driverName', (select p.first_name from public.profiles p where p.id = m.driver_id),
    'incident', m.incident,
    'paidOut', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount)) from (
       select coalesce(sp.beneficiary_name, su.name) as name, sp.amount from public.supplier_payouts sp left join public.suppliers su on su.id = sp.supplier_id where sp.order_id = o.id and sp.status in ('paid', 'processing', 'uncertain')
       union all
       select s.name, t.net_amount from public.seller_transactions t join public.shops s on s.id = t.shop_id where t.order_id = o.id and t.type = 'sale' and t.payout_id is not null and t.net_amount > 0) x), '[]'::jsonb),
    'returned', (select jsonb_build_object('at', r.created_at, 'refund', r.refund_amount, 'refundStatus', cr.status, 'restocked', r.restocked, 'driverPaid', r.driver_paid, 'note', r.note)
       from public.order_returns r left join public.customer_refunds cr on cr.id = r.refund_id where r.order_id = o.id));
end $$;

create or replace function public.admin_returned_orders() returns uuid[] language plpgsql stable security definer set search_path to '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select array_agg(r.order_id) from public.order_returns r), '{}'::uuid[]);
end $$;

create or replace function public.admin_mark_order_returned(p_order_id uuid, p_refund integer, p_restock boolean, p_recover boolean, p_pay_driver boolean, p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  o public.orders; m public.delivery_missions; v_id uuid := gen_random_uuid(); v_refund_id uuid; v_ref text; v_provider text; v_delivered boolean; v_left integer; v_driver integer := 0;
  v_note text := nullif(btrim(left(coalesce(p_note, ''), 300)), ''); v_num text; p record;
begin
  perform ezial_private.assert_admin();
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.order_returns r where r.order_id = o.id) then raise exception 'Retour déjà enregistré pour cette commande.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.international_shipments s where s.order_id = o.id) then raise exception 'Commande internationale : retour à gérer dans Retrait GP.' using errcode = 'P0001'; end if;
  select * into m from public.delivery_missions where order_id = o.id and status <> 'cancelled' order by created_at desc limit 1 for update;
  v_delivered := o.status in ('delivered', 'picked_up');
  if o.payment_status is distinct from 'paid' or not (v_delivered or coalesce(m.status = 'out_for_delivery', false)) then
    raise exception 'Seule une commande payée, livrée ou en route peut être retournée. Avant, annulez-la.' using errcode = 'P0001'; end if;
  v_left := ezial_private.refundable_left(o.id);
  if p_refund is null or p_refund < 0 or p_refund > v_left then raise exception 'Remboursement entre 0 et %.', ezial_private.fcfa(greatest(v_left, 0)) using errcode = 'P0001'; end if;
  v_num := right(o.order_number, 3);
  perform set_config('ezial.seller_cancel', 'on', true);   -- messages automatiques « annulée » remplacés par ceux d'ici

  -- Argent déjà versé à la boutique ou au fournisseur : noté « à récupérer », jamais repris automatiquement. Pas encore versé : arrêté.
  if p_recover then
    for p in select sp.* from public.supplier_payouts sp where sp.order_id = o.id and sp.status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid') for update loop
      if p.status in ('pending_authorization', 'authorized') then
        update public.supplier_payouts set status = 'cancelled', failure_reason = 'Commande retournée' where id = p.id;
        perform ezial_private.payout_event(p.id, 'cancelled', null, jsonb_build_object('reason', 'Commande retournée'));
        update public.admin_alerts set status = 'resolved', resolved_at = now() where dedupe_key = 'supplier_payout_manual:' || p.id and status = 'open';
      else
        insert into public.payout_recoveries (kind, supplier_payout_id, order_id, amount, reason, provider_reference, created_by)
        values ('supplier', p.id, o.id, p.amount, 'Commande ' || v_num || ' retournée.', p.provider_reference, (select auth.uid())) on conflict do nothing;
      end if;
    end loop;
    for p in select t.*, sp.provider_reference as pref from public.seller_transactions t left join public.seller_payouts sp on sp.id = t.payout_id
              where t.order_id = o.id and t.type = 'sale' and t.status <> 'cancelled' for update of t loop
      if p.payout_id is null and p.status <> 'paid' then
        update public.seller_transactions set status = 'cancelled', hold_reason = 'commande retournée' where id = p.id;
      elsif p.payout_id is not null and p.net_amount > 0 then
        insert into public.payout_recoveries (kind, seller_payout_id, shop_id, order_id, amount, reason, provider_reference, created_by)
        values ('seller', p.payout_id, p.shop_id, o.id, p.net_amount, 'Commande ' || v_num || ' retournée.', p.pref, (select auth.uid())) on conflict do nothing;
      end if;
    end loop;
  end if;

  if not v_delivered then   -- colis refusé ou jamais remis : la commande s'arrête, sans code de livraison
    update public.order_shops set status = 'cancelled', updated_at = now() where order_id = o.id and status <> 'cancelled';
    update public.orders set status = 'cancelled', payment_cancel_reason = 'returned', updated_at = now() where id = o.id;
    update public.delivery_missions set status = 'cancelled', updated_at = now() where id = m.id;
    if p_pay_driver and m.driver_id is not null and coalesce(m.driver_earning, 0) between 100 and 50000 then
      v_driver := m.driver_earning;
      insert into public.driver_bonuses (driver_id, amount, note, request_id, created_by) values (m.driver_id, v_driver, 'Course de la commande ' || v_num || ' (retournée)', v_id, (select auth.uid()));
    end if;
    if not p_recover then   -- décision : on ne réclame rien à la boutique ni au fournisseur
      update public.payout_recoveries set status = 'written_off', note = 'Commande retournée : décision de l''administration.', resolved_at = now(), updated_at = now() where order_id = o.id and status = 'open';
    end if;
  end if;

  if p_restock then
    perform 1 from public.product_variants pv where pv.id in (select oi.variant_id from public.order_items oi where oi.order_id = o.id) order by pv.id for update;
    update public.product_variants pv set stock = pv.stock + s.qty, updated_at = now()
      from (select oi.variant_id, sum(oi.quantity) as qty from public.order_items oi join public.order_shops os on os.id = oi.order_shop_id
             where oi.order_id = o.id and oi.variant_id is not null and not exists (select 1 from public.order_shop_cancellations c where c.order_shop_id = os.id) group by oi.variant_id) s
     where pv.id = s.variant_id;
  end if;

  if p_refund > 0 then   -- préparé seulement : l'envoi se confirme dans Admin > Remboursements
    v_provider := case when o.payment_method in ('orange_money', 'wave') then o.payment_method else 'manual' end;
    v_ref := 'RB-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    insert into public.customer_refunds (reference, source, source_id, order_id, customer_id, amount, provider, recipient_phone, idempotency_key)
    values (v_ref, 'manual', v_id, o.id, o.customer_id, p_refund, v_provider, ezial_private.normalize_whatsapp_phone(o.phone), 'refund:return:' || v_id) returning id into v_refund_id;
    perform ezial_private.refund_event(v_refund_id, 'created', (select auth.uid()), jsonb_build_object('amount', p_refund, 'provider', v_provider, 'reason', 'Commande retournée'));
  end if;
  insert into public.order_returns (id, order_id, was_delivered, refund_amount, refund_id, restocked, to_recover, driver_paid, note, created_by)
  values (v_id, o.id, v_delivered, p_refund, v_refund_id, coalesce(p_restock, false), coalesce(p_recover, false), v_driver, v_note, (select auth.uid()));
  perform ezial_private.audit('admin', 'order_returned', 'order', o.id, jsonb_build_object('refund', p_refund, 'restock', p_restock, 'recover', p_recover, 'driver', v_driver, 'delivered', v_delivered, 'note', v_note));

  if o.customer_id is not null then
    perform public.notify_user(o.customer_id, 'order_returned', 'Retour enregistré', 'Le retour de votre commande ' || o.order_number || ' est enregistré.'
      || case when p_refund > 0 then ' Remboursement prévu : ' || ezial_private.fcfa(p_refund) || '.' else '' end, '/compte/commandes', o.id, null, null, null);
  end if;
  perform public.notify_user(s.owner_id, 'seller_order_returned', 'Commande retournée', 'La commande ' || o.order_number || ' a été retournée. Ezial vous contacte si besoin.', '/pro/seller/commandes', o.id, null, null, s.id)
     from (select distinct sh.id, sh.owner_id from public.order_shops os join public.shops sh on sh.id = os.shop_id where os.order_id = o.id and sh.owner_id is not null) s;
  perform set_config('ezial.seller_cancel', '', true);
  return jsonb_build_object('refundId', v_refund_id, 'refund', p_refund, 'driverPaid', v_driver);
end $$;

revoke all on function public.driver_report_problem(uuid, text, uuid, text, text) from public, anon;
revoke all on function public.admin_order_return_info(uuid) from public, anon;
revoke all on function public.admin_returned_orders() from public, anon;
revoke all on function public.admin_mark_order_returned(uuid, integer, boolean, boolean, boolean, text) from public, anon;
grant execute on function public.driver_report_problem(uuid, text, uuid, text, text) to authenticated;
grant execute on function public.admin_order_return_info(uuid) to authenticated;
grant execute on function public.admin_returned_orders() to authenticated;
grant execute on function public.admin_mark_order_returned(uuid, integer, boolean, boolean, boolean, text) to authenticated;

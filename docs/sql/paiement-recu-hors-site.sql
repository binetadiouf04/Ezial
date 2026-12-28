-- Paiement reçu hors du site, validé par l'administration (demande de la personne, 28 déc. 2026) : une cliente dont le paiement
-- en ligne n'a pas abouti paie directement Ezial ; l'administration valide et la commande repart sans être refaite.
--  * Réservé à l'administration (assert_admin). Montant exact exigé, une seule validation par commande, tracée.
--  * Refusé si un paiement en ligne est encore ouvert (risque de double paiement) ou si le stock ne suffit plus.
--  * Ensuite, la commande suit le circuit normal d'une commande payée (préparation, livraison, versements à la « prête »).
--  * admin_order_tracking_key : lien de suivi privé à envoyer à une cliente sans compte.
-- Retour : drop des deux fonctions ; garder la table (trace comptable).
create table if not exists public.manual_order_payments (
  order_id uuid primary key references public.orders(id) on delete restrict,
  amount integer not null check (amount > 0),
  method text not null check (method in ('wave', 'orange_money')),
  note text check (length(note) <= 200),
  recorded_by uuid not null,
  recorded_at timestamptz not null default now()
);
alter table public.manual_order_payments enable row level security;
revoke all on public.manual_order_payments from anon, authenticated;
grant select on public.manual_order_payments to authenticated;
grant all on public.manual_order_payments to service_role;
drop policy if exists manual_order_payments_admin_select on public.manual_order_payments;
create policy manual_order_payments_admin_select on public.manual_order_payments for select to authenticated
  using ((select ezial_private.is_supplier_admin((select auth.uid()))));

create or replace function ezial_private.link_missing_supplier_lines(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  -- Produit relié à son fournisseur après la commande : l'arrêt et la demande fournisseur sont créés maintenant.
  insert into public.order_supplier_lines (order_id, order_item_id, product_id, variant_id, supplier_id, supplier_name, quantity, unit_cost, line_cost,
    cost_missing, pickup_address, pickup_zone, pickup_neighborhood, pickup_latitude, pickup_longitude, pickup_instructions, supplier_phone, supplier_whatsapp)
  select oi.order_id, oi.id, oi.product_id, oi.variant_id, su.id, su.name, oi.quantity, c.unit_cost,
         case when c.unit_cost is null then null else round(c.unit_cost * oi.quantity)::integer end, c.unit_cost is null,
         su.address_text, su.zone, su.neighborhood, su.latitude, su.longitude, su.pickup_instructions, su.phone, su.whatsapp_phone
    from public.order_items oi
    join public.product_suppliers ps on ps.product_id = oi.product_id
    join public.suppliers su on su.id = ps.supplier_id
    left join lateral (select x.unit_cost from public.supplier_product_costs x
                        where x.product_id = oi.product_id and (x.variant_id is not distinct from oi.variant_id or x.variant_id is null)
                        order by (x.variant_id is null) limit 1) c on true
   where oi.order_id = p_order_id
  on conflict (order_item_id) do nothing;
end $fn$;
revoke all on function ezial_private.link_missing_supplier_lines(uuid) from public, anon, authenticated;

create or replace function public.admin_record_manual_payment(p_order_id uuid, p_method text, p_amount integer, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare o public.orders; it record; v_uid uuid := (select auth.uid());
begin
  perform ezial_private.assert_admin();
  if p_method not in ('wave', 'orange_money') then raise exception 'Choisissez Wave ou Orange Money.' using errcode = 'P0001'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  if not o.payment_required or o.paid_processed_at is not null or o.payment_status in ('paid', 'refunded') then
    raise exception 'Cette commande est déjà payée.' using errcode = 'P0001';
  end if;
  if p_amount is distinct from o.total_amount::integer then
    raise exception 'Le montant reçu doit être exactement le total de la commande.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.international_shipments s where s.order_id = o.id) then
    raise exception 'Commande Retrait GP : validation à la main impossible ici.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.order_shop_cancellations c where c.order_id = o.id) then
    raise exception 'Une boutique a annulé cette commande : elle ne peut pas être validée.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payment_transactions t where t.order_id = o.id and (t.status = 'confirmed'
       or (t.status in ('initiated', 'pending', 'superseded') and t.provider_closed_at is null))) then
    raise exception 'Un paiement en ligne est encore ouvert pour cette commande. Réessayez quand elle est annulée (45 minutes environ).' using errcode = 'P0001';
  end if;

  if o.stock_released_at is not null then
    for it in select oi.variant_id, min(oi.product_name) as nom, sum(oi.quantity) as qty from public.order_items oi
               where oi.order_id = o.id and oi.variant_id is not null group by oi.variant_id order by oi.variant_id loop
      update public.product_variants set stock = stock - it.qty, updated_at = now() where id = it.variant_id and stock >= it.qty;
      if not found then raise exception 'Stock insuffisant : « % » a été vendu entre-temps.', it.nom using errcode = 'P0001'; end if;
    end loop;
  end if;

  perform ezial_private.link_missing_supplier_lines(o.id);

  insert into public.manual_order_payments (order_id, amount, method, note, recorded_by)
  values (o.id, p_amount, p_method, nullif(btrim(left(p_note, 200)), ''), v_uid);
  -- Ligne de paiement confirmée « à la main » : comptes, remboursements et détection d'un double paiement restent justes.
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key, confirmed_at, verified_status, provider_closed_at)
  values (o.id, p_method, 'confirmed', p_amount, 'manuel:' || o.id, now(), 'manual', now());
  -- D'abord payée (circuit normal d'une commande payée), puis remise en route.
  update public.orders set payment_status = 'paid', payment_method = p_method, payment_cancel_reason = null, stock_released_at = null, updated_at = now() where id = o.id;
  if o.status = 'cancelled' then
    update public.orders set status = 'confirmed', updated_at = now() where id = o.id;
    update public.order_shops set status = 'confirmed', updated_at = now() where order_id = o.id and status = 'cancelled';
    -- La vente vient d'être créée sur une part encore annulée : elle redevient une vente normale.
    update public.seller_transactions set status = 'pending', hold_reason = null
     where order_id = o.id and type = 'sale' and status = 'cancelled' and payout_id is null;
  end if;
  perform ezial_private.audit('admin', 'manual_payment_recorded', 'order', o.id,
    jsonb_build_object('order_number', o.order_number, 'amount', p_amount, 'method', p_method, 'by', v_uid));
  return jsonb_build_object('orderNumber', o.order_number, 'trackingKey', ezial_private.ensure_tracking_key(o.id));
end $fn$;

create or replace function public.admin_order_tracking_key(p_order_id uuid) returns text
language plpgsql security definer set search_path = '' as $fn$
begin
  perform ezial_private.assert_admin();
  if not exists (select 1 from public.orders o where o.id = p_order_id and o.payment_status = 'paid') then return null; end if;
  return ezial_private.ensure_tracking_key(p_order_id);
end $fn$;
revoke all on function public.admin_record_manual_payment(uuid, text, integer, text) from public, anon;
revoke all on function public.admin_order_tracking_key(uuid) from public, anon;
grant execute on function public.admin_record_manual_payment(uuid, text, integer, text) to authenticated;
grant execute on function public.admin_order_tracking_key(uuid) to authenticated;

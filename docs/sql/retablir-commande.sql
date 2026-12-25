-- Rétablir une commande annulée (demande de la personne, 25 déc. 2026) : bouton « Rétablir la commande » dans l'Admin.
-- Seulement pour une part PAYÉE par le client et pas encore remboursée. En une seule transaction :
--   la part et la commande redeviennent « confirmée » ; le remboursement en attente est annulé ; la vente est de nouveau comptée ;
--   le stock remis en vente est repris ; le client est prévenu. L'annulation est retirée, sa copie complète reste dans finance_audit_log.
-- Refusé si : remboursement parti, incertain ou fait ; stock insuffisant ; livraison des autres boutiques déjà organisée.
-- Aucun argent n'est envoyé. Idempotent. Retour : retablir-commande-retour.sql.
create or replace function ezial_private.restore_order_shop(p_order_shop_id uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare os public.order_shops; o public.orders; c public.order_shop_cancellations; r record; it record; v_refunds integer := 0; v_order uuid;
begin
  select s.order_id into v_order from public.order_shops s where s.id = p_order_shop_id;
  select * into o from public.orders where id = v_order for update;
  select * into os from public.order_shops where id = p_order_shop_id for update;
  select * into c from public.order_shop_cancellations where order_shop_id = p_order_shop_id for update;
  if os.id is null or o.id is null then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  if os.status <> 'cancelled' or c.id is null then raise exception 'Cette commande n''est pas annulée, ou ne peut pas être rétablie.' using errcode = 'P0001'; end if;
  if not c.order_was_paid or o.payment_status is distinct from 'paid' then
    raise exception 'Commande non payée : le client doit commander à nouveau.' using errcode = 'P0001';
  end if;
  if c.refund_status = 'refunded' then raise exception 'Le client a déjà été remboursé : il doit commander à nouveau.' using errcode = 'P0001'; end if;
  if c.stop_removed and not c.mission_cancelled then
    raise exception 'La livraison des autres boutiques est déjà organisée : rétablissement impossible.' using errcode = 'P0001';
  end if;

  for r in select x.id, x.status, x.reference from public.customer_refunds x where x.source = 'shop_cancellation' and x.source_id = c.id and x.status <> 'cancelled' for update loop
    if r.status in ('processing', 'uncertain', 'paid') then
      raise exception 'Le remboursement de cette commande est déjà parti (ou en cours) : elle ne peut plus être rétablie.' using errcode = 'P0001';
    end if;
    update public.customer_refunds set status = 'cancelled', failure_reason = 'Commande rétablie' where id = r.id;
    perform ezial_private.refund_event(r.id, 'cancelled', p_actor, jsonb_build_object('reason', 'Commande rétablie'));
    v_refunds := v_refunds + 1;
  end loop;

  if c.stock_released_at is not null and o.stock_released_at is null then
    for it in select oi.variant_id, sum(oi.quantity)::integer as qty from public.order_items oi
               where oi.order_shop_id = os.id and oi.variant_id is not null group by oi.variant_id order by oi.variant_id loop
      update public.product_variants set stock = stock - it.qty, updated_at = now() where id = it.variant_id and stock >= it.qty;
      if not found then raise exception 'Stock insuffisant : l''article a été vendu entre-temps.' using errcode = 'P0001'; end if;
    end loop;
  end if;

  if c.mission_cancelled then
    -- Mission vide annulée : retirée pour que « prête » crée une nouvelle course.
    delete from public.delivery_missions m where m.order_id = o.id and m.status = 'cancelled'
       and not exists (select 1 from public.delivery_stops ds where ds.mission_id = m.id);
  end if;

  perform ezial_private.audit(case when p_actor is null then 'system' else 'admin' end, 'order_shop_restored', 'order_shop', os.id,
    jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'refunds_cancelled', v_refunds, 'cancellation', to_jsonb(c)));
  delete from public.order_shop_cancellations where id = c.id;

  if o.status = 'cancelled' then
    update public.orders set status = 'confirmed', payment_cancel_reason = null, updated_at = now() where id = o.id;
  end if;
  update public.seller_transactions set status = 'pending', hold_reason = null
   where order_shop_id = os.id and type = 'sale' and status = 'cancelled' and payout_id is null;
  update public.order_shops set status = 'confirmed', updated_at = now() where id = os.id;

  update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = p_actor
   where order_id = o.id and kind = 'payment_alert' and status = 'open' and payload->>'type' = 'remboursement';

  if o.customer_id is not null then
    perform public.notify_user(o.customer_id, 'order_confirmed', 'Commande rétablie',
      'Votre commande ' || coalesce(o.order_number, '') || ' est rétablie : elle va être préparée et livrée. Le remboursement annoncé n''aura pas lieu.',
      '/compte/commande/' || coalesce(o.order_number, ''), o.id, null, null, os.shop_id);
  end if;
  return jsonb_build_object('success', true, 'order_number', o.order_number, 'refunds_cancelled', v_refunds);
end $$;
revoke all on function ezial_private.restore_order_shop(uuid, uuid) from public, anon, authenticated;

create or replace function public.admin_restore_order_shop(p_order_shop_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return ezial_private.restore_order_shop(p_order_shop_id, (select auth.uid()));
end $$;
revoke all on function public.admin_restore_order_shop(uuid) from public, anon;
grant execute on function public.admin_restore_order_shop(uuid) to authenticated;

-- Parts d'une commande que l'Admin peut rétablir (pour n'afficher le bouton que lorsqu'il marchera). Lecture seule, admin seulement.
create or replace function public.admin_restorable_order_shops(p_order_id uuid) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select array_agg(s.id) from public.order_shops s
    join public.orders o on o.id = s.order_id
    join public.order_shop_cancellations c on c.order_shop_id = s.id
    where s.order_id = p_order_id and s.status = 'cancelled' and c.order_was_paid and o.payment_status = 'paid'
      and c.refund_status is distinct from 'refunded' and (not c.stop_removed or c.mission_cancelled)
      and not exists (select 1 from public.customer_refunds r where r.source = 'shop_cancellation' and r.source_id = c.id
                       and r.status in ('processing', 'uncertain', 'paid'))), '{}'::uuid[]);
end $$;
revoke all on function public.admin_restorable_order_shops(uuid) from public, anon;
grant execute on function public.admin_restorable_order_shops(uuid) to authenticated;

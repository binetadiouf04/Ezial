-- Suivi après livraison : la commande suit la course, e-mail unique, messages justes, alerte paiement non démarré.
select tests.reset();
update public.payment_settings set collections_enabled = true, orange_money_enabled = true;
delete from public.email_outbox; delete from public.reminders_sent;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; drv uuid := '00000000-0000-4000-8000-0000000000aa'; o1 uuid; o2 uuid; o3 uuid; m uuid; n int; earn int;
begin
  -- Commande à deux boutiques, payée puis livrée
  o1 := tests.place('orange_money', true); insert into public.payment_transactions (order_id, provider, amount, currency, status, idempotency_key) select o1, 'orange_money', total_amount, 'XOF', 'confirmed', 'suivi-' || o1 from public.orders where id = o1;
  update public.orders set payment_required = true, payment_status = 'paid', email = 'client@exemple.com' where id = o1;
  update public.order_shops set status = 'preparing' where order_id = o1; update public.order_shops set status = 'ready' where order_id = o1;
  select id, driver_earning into m, earn from public.delivery_missions where order_id = o1; perform tests.check(m is not null, 'Prête : course créée');
  update public.delivery_stops set status = 'picked_up' where mission_id = m; update public.delivery_missions set status = 'accepted', driver_id = drv where id = m;
  update public.delivery_missions set status = 'out_for_delivery' where id = m;
  perform tests.check((select status from public.orders where id = o1) = 'out_for_delivery' and not exists (select 1 from public.email_outbox where order_id = o1 and kind = 'order_delivered'), 'Livreur parti : commande « en livraison », pas d''e-mail de livraison');
  perform set_config('ezial.delivery_confirmed_by_server', 'on', true); perform tests.as_user(drv); perform tests.as_system();
  update public.delivery_missions set status = 'delivered', delivered_at = now() where id = m;
  perform tests.check((select status from public.orders where id = o1) = 'delivered', 'Livrée : la commande passe « livrée »');
  perform tests.check(not exists (select 1 from public.order_shops where order_id = o1 and status <> 'delivered'), 'Livrée : les parts des deux boutiques aussi');
  perform tests.check((select count(*) from public.email_outbox where order_id = o1 and kind = 'order_delivered') = 1, 'Livrée : un seul e-mail « Commande livrée »');
  update public.delivery_missions set delivered_at = now() where id = m; perform tests.check((select count(*) from public.email_outbox where order_id = o1 and kind = 'order_delivered') = 1, 'Aucun doublon');
  perform tests.check((select count(*) from public.seller_transactions where order_id = o1 and type = 'sale' and status in ('available', 'paid')) = 2, 'Ventes toujours versables aux boutiques');
  perform tests.check((select driver_earning from public.delivery_missions where id = m) = earn, 'Gain du livreur inchangé');
  if to_regprocedure('ezial_private.ticket_phase(uuid)') is not null then perform tests.check(ezial_private.ticket_phase(o1) = 'done' and not ezial_private.ticket_late_or_incident(o1), 'Ticket : terminé, plus « en retard »'); end if;

  -- Une part annulée : la commande se termine quand même
  o2 := tests.place('orange_money', true); update public.orders set payment_required = true, payment_status = 'paid' where id = o2;
  update public.order_shops set status = 'cancelled' where order_id = o2 and shop_id = '00000000-0000-4000-8000-0000000000b2';
  update public.order_shops set status = 'preparing' where order_id = o2 and status = 'confirmed'; update public.order_shops set status = 'ready' where order_id = o2 and status = 'preparing';
  update public.delivery_missions set status = 'delivered' where order_id = o2;
  perform tests.check((select status from public.orders where id = o2) = 'delivered' and (select count(*) from public.order_shops where order_id = o2 and status = 'cancelled') = 1, 'Part annulée : le reste est livré, la part reste annulée');

  -- Retrait en boutique
  update public.orders set status = 'confirmed', fulfillment_type = 'pickup' where id = o2; update public.order_shops set fulfillment_type = 'pickup', status = 'ready_for_pickup' where order_id = o2 and status = 'delivered';
  update public.order_shops set status = 'picked_up' where order_id = o2 and status = 'ready_for_pickup';
  perform tests.check((select status from public.orders where id = o2) = 'picked_up', 'Retrait en boutique : commande « récupérée »');

  -- Jamais payée
  o3 := tests.place('orange_money'); update public.orders set payment_required = true, paid_processed_at = null, payment_status = 'pending', created_at = now() - interval '5 minutes' where id = o3;
  delete from public.payment_transactions where order_id = o3; delete from public.notifications; delete from public.admin_notifications;
  n := ezial_private.payment_start_watch(); perform tests.check(n = 1 and (select count(*) from public.admin_notifications where type = 'payment_not_started' and order_id = o3) = 1, 'Paiement non démarré : Ezial prévenu');
  perform tests.check(ezial_private.payment_start_watch() = 0, 'Une seule alerte par commande');
  update public.orders set status = 'cancelled', payment_status = 'failed' where id = o3; update public.order_shops set status = 'cancelled' where order_id = o3;
  perform tests.check(not exists (select 1 from public.notifications where user_id = cust and order_id = o3), 'Jamais payée : plus de message « une partie de votre commande »');
end $$;

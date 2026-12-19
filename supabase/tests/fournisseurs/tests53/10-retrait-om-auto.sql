-- Retraits des livreurs en Orange Money : envoi automatique (docs/sql/livreurs-retrait-om-auto.sql).
select tests.reset();
delete from public.driver_withdrawals; delete from public.driver_payout_methods;
do $$
declare drv uuid := '00000000-0000-4000-8000-0000000000ae'; drv2 uuid := '00000000-0000-4000-8000-0000000000af';
  cust uuid := '00000000-0000-4000-8000-0000000000c1';
  o1 uuid; o2 uuid; j jsonb; w uuid; w2 uuid; n int; r text; ids uuid[];
begin
  update public.payment_settings set driver_withdrawals_enabled = false, driver_withdrawal_min_fcfa = null, driver_withdrawal_max_fcfa = null;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q53a') returning id into o1;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q53b') returning id into o2;
  insert into public.delivery_missions (order_id, status, driver_id, driver_earning, delivered_at) values (o1, 'delivered', drv, 3000, now()), (o2, 'delivered', drv2, 2000, now());
  perform tests.as_user(drv); r := public.driver_submit_payout_method('77 111 22 33', 'orange_money'); perform tests.as_system();
  perform tests.as_user(drv2); r := public.driver_submit_payout_method('78 222 33 44', 'wave'); perform tests.as_system();
  perform tests.as_user(drv); j := public.driver_request_withdrawal(3000); perform tests.as_system(); w := (j->>'id')::uuid;
  perform tests.as_user(drv2); j := public.driver_request_withdrawal(2000); perform tests.as_system(); w2 := (j->>'id')::uuid;

  -- Éteint : rien n'est réservé
  select count(*) into n from public.driver_withdrawals_claim(10, 'orange_money');
  perform tests.check(n = 0, 'Interrupteur éteint : aucun retrait Orange Money réservé');

  update public.payment_settings set driver_withdrawals_enabled = true;
  -- Moyen inconnu : rien
  select count(*) into n from public.driver_withdrawals_claim(10, 'paypal');
  perform tests.check(n = 0, 'Moyen inconnu : rien de réservé');
  -- Orange Money : seul le retrait Orange Money part
  select count(*) into n from public.driver_withdrawals_claim(10, 'orange_money');
  perform tests.check(n = 1 and (select status from public.driver_withdrawals where id = w) = 'processing' and (select attempts from public.driver_withdrawals where id = w) = 1
    and (select status from public.driver_withdrawals where id = w2) = 'requested', 'Orange Money : seul le retrait Orange Money est réservé (le Wave reste demandé)');
  -- Pas de double réservation
  select count(*) into n from public.driver_withdrawals_claim(10, 'orange_money');
  perform tests.check(n = 0, 'Retrait déjà réservé : jamais réservé deux fois');
  -- La variante Wave ne touche pas Orange Money, et réserve le Wave
  select count(*) into n from public.driver_withdrawals_claim(10, 'wave');
  perform tests.check(n = 1 and (select status from public.driver_withdrawals where id = w2) = 'processing', 'Wave : le retrait Wave est réservé, sans toucher à Orange Money');
  -- Ancienne fonction à un argument : toujours Wave seulement
  update public.driver_withdrawals set status = 'requested', next_attempt_at = now() where id in (w, w2);
  select count(*) into n from public.driver_withdrawals_claim(10);
  perform tests.check(n = 1 and (select status from public.driver_withdrawals where id = w) = 'requested', 'Ancienne fonction à un argument : toujours Wave seulement');
  -- Rapprochement par moyen
  update public.driver_withdrawals set status = 'unknown', updated_at = now() where id in (w, w2);
  select count(*) into n from public.driver_withdrawals_to_reconcile(20, 'orange_money');
  perform tests.check(n = 1, 'Rapprochement : un seul retrait Orange Money incertain listé');
  select count(*) into n from public.driver_withdrawals_to_reconcile(20, 'wave');
  perform tests.check(n = 1, 'Rapprochement : un seul retrait Wave incertain listé');
  -- Changement de numéro en attente : retrait suspendu
  update public.driver_withdrawals set status = 'requested', next_attempt_at = now() where id = w;
  insert into public.driver_payout_methods (driver_id, provider, phone) values (drv, 'orange_money', '+221771112299');
  select count(*) into n from public.driver_withdrawals_claim(10, 'orange_money');
  perform tests.check(n = 0, 'Changement de numéro en attente : retrait Orange Money non envoyé');
  -- Droits : réservé au serveur
  perform tests.check(not has_function_privilege('authenticated', 'public.driver_withdrawals_claim(integer, text)', 'execute')
    and not has_function_privilege('authenticated', 'public.driver_withdrawals_to_reconcile(integer, text)', 'execute')
    and has_function_privilege('service_role', 'public.driver_withdrawals_claim(integer, text)', 'execute'), 'Droits : réservé à service_role');
  update public.payment_settings set driver_withdrawals_enabled = false;
end $$;
delete from public.driver_withdrawals; delete from public.driver_payout_methods;

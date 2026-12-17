-- Retraits des livreurs : Wave ou Orange Money (docs/sql/livreurs-retrait-orange-money.sql).
select tests.reset();
delete from public.driver_withdrawals; delete from public.driver_payout_methods;
do $$
declare drv uuid := '00000000-0000-4000-8000-0000000000ae'; drv2 uuid := '00000000-0000-4000-8000-0000000000af';
  cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  o1 uuid; o2 uuid; j jsonb; e text; w uuid; w2 uuid; n int; r text; ops jsonb;
begin
  update public.payment_settings set driver_withdrawals_enabled = false, driver_withdrawal_min_fcfa = null, driver_withdrawal_max_fcfa = null;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q51a') returning id into o1;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q51b') returning id into o2;
  insert into public.delivery_missions (order_id, status, driver_id, driver_earning, delivered_at) values (o1, 'delivered', drv, 3000, now()), (o2, 'delivered', drv2, 2000, now());

  -- Choix du moyen
  perform tests.as_user(drv); e := tests.err('select public.driver_submit_payout_method(''77 111 22 33'', ''paypal'')'); perform tests.as_system();
  perform tests.check(e like '%Wave ou Orange Money%', 'Moyen inconnu refusé');
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(1000)'); perform tests.as_system();
  perform tests.check(e like '%numéro Wave ou Orange Money%', 'Retrait sans numéro refusé (message mis à jour)');
  perform tests.as_user(drv); r := public.driver_submit_payout_method('77 111 22 33', 'orange_money'); perform tests.as_system();
  perform tests.check(r = 'approved' and (select provider from public.driver_payout_methods where driver_id = drv and status = 'approved') = 'orange_money', 'Premier numéro Orange Money enregistré');
  perform tests.as_user(drv2); r := public.driver_submit_payout_method('78 222 33 44'); perform tests.as_system();
  perform tests.check((select provider from public.driver_payout_methods where driver_id = drv2 and status = 'approved') = 'wave', 'Ancien appel sans moyen : Wave par défaut');

  -- Plafonné au solde, moyen figé à la demande
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(3001)'); perform tests.as_system();
  perform tests.check(e like '%supérieur à votre solde%', 'Orange Money : retrait supérieur au solde refusé');
  perform tests.as_user(drv); j := public.driver_request_withdrawal(3000); perform tests.as_system();
  w := (j->>'id')::uuid;
  perform tests.check((select provider from public.driver_withdrawals where id = w) = 'orange_money' and (select recipient_phone from public.driver_withdrawals where id = w) = '+221771112233', 'Retrait Orange Money : moyen et numéro figés');
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check((j->>'available')::int = 0 and (j->>'reserved')::int = 3000, 'Solde réservé : plus rien à retirer');
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(1)'); perform tests.as_system();
  perform tests.check(e like '%déjà en cours%', 'Un seul retrait ouvert à la fois');

  -- Envoi automatique : Wave seulement
  perform tests.as_user(drv2); j := public.driver_request_withdrawal(2000); perform tests.as_system();
  w2 := (j->>'id')::uuid;
  update public.payment_settings set driver_withdrawals_enabled = true;
  select count(*) into n from public.driver_withdrawals_claim(10);
  perform tests.check(n = 1 and (select status from public.driver_withdrawals where id = w2) = 'processing' and (select status from public.driver_withdrawals where id = w) = 'requested',
    'Allumé : seul le retrait Wave part automatiquement ; Orange Money reste « demandé »');

  -- Administration : moyen et numéro visibles, règlement manuel
  perform tests.as_user(admin); ops := public.admin_wave_operations('driver', null, null, null, null, 50);
  perform tests.check((select count(*) from jsonb_array_elements(ops) x where x->>'beneficiary' like '%Orange Money +221771112233%') = 1, 'Admin : « Orange Money +221… » affiché pour le retrait Orange Money');
  r := public.admin_settle_driver_withdrawal(w, 'paid', 'MP261217.0001.A1', null);
  perform tests.as_system();
  perform tests.check(r = 'succeeded' and (select manual_reference from public.driver_withdrawals where id = w) = 'MP261217.0001.A1', 'Retrait Orange Money réglé à la main, référence conservée');
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check((j->>'withdrawn')::int = 3000 and (j->>'available')::int = 0, 'Total retiré 3 000 FCFA, solde 0');
  update public.payment_settings set driver_withdrawals_enabled = false;
end $$;
delete from public.driver_withdrawals; delete from public.driver_payout_methods;

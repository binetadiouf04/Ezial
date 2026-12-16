-- Retraits des livreurs (docs/sql/wave-2-versements.sql) : solde réel, réservation atomique, règlement manuel tant que Wave est éteint.
select tests.reset();
delete from public.driver_withdrawals; delete from public.driver_payout_methods;
do $$
declare drv uuid := '00000000-0000-4000-8000-0000000000ae'; drv2 uuid := '00000000-0000-4000-8000-0000000000af';
  cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  o1 uuid; o2 uuid; o3 uuid; j jsonb; e text; w uuid; w2 uuid; req uuid := gen_random_uuid(); n int; r text; m uuid;
begin
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q44a') returning id into o1;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q44b') returning id into o2;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q44c') returning id into o3;
  insert into public.delivery_missions (order_id, status, driver_id, driver_earning, delivered_at) values
    (o1, 'delivered', drv, 3000, now()), (o2, 'delivered', drv, 4000, now()), (o3, 'out_for_delivery', drv, 1500, null);

  -- Droits
  perform tests.as_user(cust); e := tests.err('select public.driver_wallet()'); perform tests.as_system();
  perform tests.check(e like '%Réservé aux livreurs%', 'Un client ne lit pas de solde livreur (' || e || ')');
  perform tests.as_user(null, 'anon'); e := tests.err('select count(*) from public.driver_withdrawals'); perform tests.as_system();
  perform tests.check(e like '%permission denied%', 'Anonyme : aucun accès aux retraits');

  -- Solde : seules les livraisons terminées comptent ; en cours = gains en attente
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check((j->>'available')::int = 7000 and (j->>'pendingGains')::int = 1500 and (j->>'week')::int = 7000 and (j->>'year')::int = 7000 and (j->>'withdrawn')::int = 0,
    'Solde livreur : 7 000 disponibles (livraisons terminées), 1 500 en attente, gains semaine et année');

  -- Numéro obligatoire puis premier numéro validé
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(1000)'); perform tests.as_system();
  perform tests.check(e like '%numéro Wave%', 'Retrait sans numéro refusé');
  perform tests.as_user(drv); r := public.driver_submit_payout_method('77 111 22 33'); perform tests.as_system();
  perform tests.check(r = 'approved' and exists (select 1 from public.driver_payout_methods where driver_id = drv and phone = '+221771112233' and status = 'approved'), 'Premier numéro Wave enregistré au format +221');

  -- Interrupteur Wave éteint : la demande fonctionne quand même (montant réservé, administration prévenue)
  perform tests.as_user(drv); j := public.driver_request_withdrawal(5000, false, req); perform tests.as_system();
  w := (j->>'id')::uuid;
  perform tests.check((select status = 'requested' and amount = 5000 and recipient_phone = '+221771112233' from public.driver_withdrawals where id = w), 'Demande de 5 000 enregistrée, montant et numéro figés');
  perform tests.check(exists (select 1 from public.notifications where user_id = drv and body = 'Votre demande de retrait de 5 000 FCFA a bien été enregistrée.'), 'Livreur prévenu : « Votre demande de retrait de 5 000 FCFA a bien été enregistrée. »');
  perform tests.check(exists (select 1 from public.admin_notifications where type = 'driver_withdrawal'), 'Administration prévenue d''une demande à régler');
  perform tests.as_user(drv); j := public.driver_request_withdrawal(5000, false, req); perform tests.as_system();
  perform tests.check((j->>'duplicate')::boolean and (select count(*) from public.driver_withdrawals) = 1, 'Double clic : même demande renvoyée, aucune seconde réservation');
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(1000)'); perform tests.as_system();
  perform tests.check(e like '%déjà en cours%', 'Second retrait pendant le premier : refusé');
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check((j->>'available')::int = 2000 and (j->>'reserved')::int = 5000, 'Montant réservé : 2 000 disponibles, 5 000 en cours');
  e := tests.err(format('insert into public.driver_withdrawals (driver_id, payout_method_id, recipient_phone, amount, idempotency_key) select %L, id, phone, 100, ''q44-x'' from public.driver_payout_methods where driver_id = %L and status = ''approved''', drv, drv));
  perform tests.check(e like '%driver_withdrawals_one_open%', 'Deux retraits simultanés : interdit par la base (un seul retrait ouvert)');

  -- Un autre livreur ne voit ni ne règle ce retrait ; seul un administrateur règle
  perform tests.as_user(drv2); select count(*) into n from public.driver_withdrawals; perform tests.as_system();
  perform tests.check(n = 0, 'Un autre livreur ne voit pas ce retrait');
  perform tests.as_user(drv); e := tests.err(format('select public.admin_settle_driver_withdrawal(%L, ''paid'', ''x'')', w)); perform tests.as_system();
  perform tests.check(e like '%Accès refusé%', 'Le livreur ne peut pas marquer son retrait « payé »');
  perform tests.as_user(admin); e := tests.err(format('select public.admin_settle_driver_withdrawal(%L, ''paid'', '' '')', w)); perform tests.as_system();
  perform tests.check(e like '%Référence%', 'Paiement manuel sans référence refusé');
  perform tests.as_user(admin); r := public.admin_settle_driver_withdrawal(w, 'paid', 'Wave manuel TX123'); perform tests.as_system();
  perform tests.check(r = 'succeeded' and exists (select 1 from public.notifications where user_id = drv and body = 'Votre retrait de 5 000 FCFA a été effectué avec succès.'),
    'Admin : payé à la main → livreur prévenu du succès');
  perform tests.as_user(admin); e := tests.err(format('select public.admin_settle_driver_withdrawal(%L, ''refused'')', w)); perform tests.as_system();
  perform tests.check(e like '%déjà traitée%', 'Retrait déjà payé : aucun second règlement');

  -- Supérieur au solde, montant manipulé, tout retirer puis refus (montant libéré)
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(2001)'); perform tests.as_system();
  perform tests.check(e like '%supérieur à votre solde%', 'Retrait supérieur au solde refusé');
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(-500)'); perform tests.as_system();
  perform tests.check(e like '%Aucun montant%', 'Montant négatif (manipulation) refusé');
  perform tests.as_user(drv); j := public.driver_request_withdrawal(null, true); perform tests.as_system();
  w2 := (j->>'id')::uuid;
  perform tests.check((j->>'amount')::int = 2000, 'Tout retirer : 2 000 (solde exact)');
  perform tests.as_user(admin); r := public.admin_settle_driver_withdrawal(w2, 'refused', null, 'Numéro à vérifier'); perform tests.as_system();
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check(r = 'cancelled' and (j->>'available')::int = 2000 and (j->>'withdrawn')::int = 5000, 'Refus : montant libéré (2 000 disponibles), total retiré 5 000');
  perform tests.check(exists (select 1 from public.notifications where user_id = drv and body like 'Votre demande de retrait de 2 000 FCFA a été refusée : Numéro à vérifier.%'), 'Livreur prévenu du refus');

  -- Changement de numéro : tracé, vérifié par un administrateur, retraits suspendus pendant la vérification
  perform tests.as_user(drv); r := public.driver_submit_payout_method('+221 78 999 00 11'); perform tests.as_system();
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(1000)'); perform tests.as_system();
  perform tests.check(r = 'pending_review' and e like '%vérification%', 'Nouveau numéro en vérification : retrait suspendu');
  select id into m from public.driver_payout_methods where driver_id = drv and status = 'pending_review';
  perform tests.as_user(admin); r := public.admin_review_driver_payout_method(m, true); perform tests.as_system();
  perform tests.check((select phone from public.driver_payout_methods where driver_id = drv and status = 'approved') = '+221789990011'
    and (select count(*) from public.driver_payout_methods where driver_id = drv) = 2, 'Numéro validé par l''admin ; ancien numéro conservé dans l''historique');

  -- Bornes configurables
  update public.payment_settings set driver_withdrawal_min_fcfa = 1500;
  perform tests.as_user(drv); e := tests.err('select public.driver_request_withdrawal(1000)'); perform tests.as_system();
  perform tests.check(e like '%minimum%', 'Montant minimum configurable respecté');
  update public.payment_settings set driver_withdrawal_min_fcfa = null;

  -- Interrupteur allumé : la demande faite plus tôt part par Wave (file, verrou, résultat idempotent)
  perform tests.as_user(drv); j := public.driver_request_withdrawal(1500); perform tests.as_system();
  w := (j->>'id')::uuid;
  select count(*) into n from public.driver_withdrawals_claim(10);
  perform tests.check(n = 0, 'Interrupteur éteint : rien n''est envoyé à Wave');
  update public.payment_settings set driver_withdrawals_enabled = true;
  select count(*) into n from public.driver_withdrawals_claim(10);
  perform tests.check(n = 1 and (select recipient_phone from public.driver_withdrawals where id = w) = '+221789990011', 'Allumage : la demande en attente part automatiquement, vers le numéro figé');
  select count(*) into n from public.driver_withdrawals_claim(10);
  perform tests.check(n = 0, 'Second passage simultané : rien à reprendre');
  perform tests.as_user(admin); e := tests.err(format('select public.admin_settle_driver_withdrawal(%L, ''refused'')', w)); perform tests.as_system();
  perform tests.check(e like '%déjà envoyée%', 'Retrait envoyé à Wave : aucun règlement manuel possible');
  r := public.driver_withdrawal_record_result(w, 'unknown', null, 'réseau');
  perform tests.check(r = 'unknown' and exists (select 1 from public.driver_withdrawals_to_reconcile(10) x where x.id = w), 'Résultat incertain : réservation conservée, à vérifier auprès de Wave');
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check((j->>'reserved')::int = 1500, 'Incertain : montant toujours réservé');
  r := public.driver_withdrawal_record_result(w, 'retry', null, 'introuvable');
  perform tests.check(r = 'requested' and (select idempotency_key from public.driver_withdrawals where id = w) like 'driver-withdrawal:%', 'Introuvable chez Wave : nouvel envoi avec la même clé');
  perform public.driver_withdrawals_claim(10);
  r := public.driver_withdrawal_record_result(w, 'succeeded', 'pt-0009abc', null, 15);
  r := public.driver_withdrawal_record_result(w, 'succeeded', 'pt-0009abc', null, 15);
  r := public.driver_withdrawal_record_result(w, 'failed', null, 'tardif');
  perform tests.check(r = 'succeeded' and (select provider_fee from public.driver_withdrawals where id = w) = 15
    and (select count(*) from public.notifications where user_id = drv and body = 'Votre retrait de 1 500 FCFA a été effectué avec succès.') = 1,
    'Succès reçu deux fois puis échec tardif : un seul succès, un seul message, frais Wave enregistrés');
  perform tests.as_user(drv); j := public.driver_wallet(); perform tests.as_system();
  perform tests.check((j->>'available')::int = 500 and (j->>'withdrawn')::int = 6500 and jsonb_array_length(j->'history') = 3, 'Historique et solde final cohérents (500 disponibles, 6 500 retirés)');
end $$;
delete from public.driver_withdrawals; delete from public.driver_payout_methods;
update public.payment_settings set driver_withdrawals_enabled = false, driver_withdrawal_min_fcfa = null, driver_withdrawal_max_fcfa = null;

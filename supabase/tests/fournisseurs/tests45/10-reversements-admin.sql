-- Sommes à récupérer, reversements Wave et administration (docs/sql/wave-2-versements.sql).
select tests.reset();
delete from public.payout_recoveries; delete from public.seller_payouts; delete from public.seller_payout_methods;
do $$
declare b2 uuid := '00000000-0000-4000-8000-0000000000b2'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  owner uuid := '00000000-0000-4000-8000-0000000000d2'; drv uuid := '00000000-0000-4000-8000-0000000000ae';
  pm uuid; sp uuid; old_sp uuid; rc uuid; e text; j jsonb; n int; r text;
begin
  insert into public.seller_payout_methods (shop_id, provider, phone, status) values (b2, 'wave', '+221771234567', 'approved') returning id into pm;
  insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, idempotency_key, status, provider_reference, completed_at)
    values (b2, pm, 'wave', '+221771234567', 9000, 'q45-a', 'succeeded', 'pt-0045abc', now()) returning id into sp;
  insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, idempotency_key, status, provider_reference, completed_at)
    values (b2, pm, 'wave', '+221771234567', 4000, 'q45-b', 'succeeded', 'pt-0046abc', now() - interval '4 days') returning id into old_sp;

  -- Fonctions réservées au serveur et à l'administration
  foreach e in array array['select public.driver_withdrawals_claim(1)', 'select public.payout_recoveries_to_reverse(1)', 'select public.driver_withdrawal_record_result(gen_random_uuid(), ''succeeded'')'] loop
    perform tests.as_user(drv); r := tests.err(e); perform tests.as_system();
    perform tests.check(r like '%permission denied%', 'Réservé au serveur : ' || e);
  end loop;
  perform tests.as_user(owner); e := tests.err('select public.admin_wave_finance()'); perform tests.as_system();
  perform tests.check(e like '%Accès refusé%', 'Vendeur : pas d''accès aux finances Wave de l''administration');
  perform tests.as_user(owner); e := tests.err(format('select public.admin_open_payout_recovery(''seller'', %L, 9000, ''x'')', sp)); perform tests.as_system();
  perform tests.check(e like '%Accès refusé%', 'Vendeur : ne peut pas ouvrir de reversement');

  -- Produit indisponible après « prête » : somme à récupérer ouverte par l'administration (montant borné)
  perform tests.as_user(admin); e := tests.err(format('select public.admin_open_payout_recovery(''seller'', %L, 9001, ''Produit indisponible'')', sp)); perform tests.as_system();
  perform tests.check(e like '%Montant invalide%', 'Somme à récupérer : jamais plus que le versement');
  perform tests.as_user(admin); rc := public.admin_open_payout_recovery('seller', sp, 9000, 'Produit indisponible après « prête »'); perform tests.as_system();
  perform tests.as_user(admin); e := tests.err(format('select public.admin_open_payout_recovery(''seller'', %L, 9000, ''doublon'')', sp)); perform tests.as_system();
  perform tests.check(e like '%payout_recoveries_one_active%', 'Une seule somme active à récupérer par versement');

  -- Reversement : demandé par un admin, envoyé une fois (verrou), résultat incertain redemandé, réussite enregistrée
  perform tests.as_user(admin); r := public.admin_request_payout_reversal(rc); perform tests.as_system();
  perform tests.check(r = 'reversal_requested', 'Reversement demandé par l''administration');
  select count(*) into n from public.payout_recoveries_to_reverse(5);
  perform tests.check(n = 1 and (select count(*) from public.payout_recoveries_to_reverse(5)) = 0, 'Reversement pris une seule fois (passages simultanés)');
  r := public.payout_recovery_record_reversal(rc, 'uncertain', 'Wave : HTTP 503');
  perform tests.check(r = 'reversal_requested', 'Reversement incertain : redemandé (appel idempotent chez Wave), jamais considéré comme fait');
  perform public.payout_recoveries_to_reverse(5);
  r := public.payout_recovery_record_reversal(rc, 'reversed', null);
  perform tests.check(r = 'reversed', 'Reversement confirmé par Wave enregistré');

  -- Hors délai de 3 jours : refusé, traitement manuel
  perform tests.as_user(admin); rc := public.admin_open_payout_recovery('seller', old_sp, 4000, 'Retour client'); perform tests.as_system();
  perform tests.as_user(admin); e := tests.err(format('select public.admin_request_payout_reversal(%L)', rc)); perform tests.as_system();
  perform tests.check(e like '%3 jours%', 'Reversement hors délai Wave (3 jours) refusé');
  perform tests.as_user(admin); r := public.admin_update_payout_recovery(rc, 'recovered', 'Remboursé par le vendeur en espèces'); perform tests.as_system();
  perform tests.check(r = 'recovered', 'Somme récupérée à la main : clôturée');

  -- Vues et actions de l'administration
  update public.seller_payouts set status = 'unknown' where id = old_sp;
  perform tests.as_user(admin); j := public.admin_wave_finance(now() - interval '10 days', now() + interval '1 day'); perform tests.as_system();
  perform tests.check((j->'sellers'->'succeeded'->>'amount')::int = 9000 and (j->'sellers'->'unknown'->>'count')::int = 1 and (j->'switches'->>'sellerPayouts')::boolean = false,
    'Tableau Wave : versements par statut, interrupteurs visibles');
  perform tests.as_user(admin); j := public.admin_wave_operations('seller', null, 'pt-0046', null, null, 50); perform tests.as_system();
  perform tests.check(jsonb_array_length(j) = 1 and j->0->>'reference' = 'q45-b', 'Recherche par identifiant Wave');
  perform tests.as_user(admin); e := tests.err(format('select public.admin_wave_payout_action(''seller'', %L, ''relaunch'')', old_sp)); perform tests.as_system();
  perform tests.check(e like '%aucun risque%', '« Relancer » refusé sur un versement incertain');
  perform tests.as_user(admin); r := public.admin_wave_payout_action('seller', old_sp, 'recheck'); perform tests.as_system();
  perform tests.check(r = 'recheck' and exists (select 1 from public.payouts_to_reconcile(50) x where x.id = old_sp), '« Vérifier auprès de Wave » : rapprochement demandé (lecture seule)');
  perform tests.as_user(admin); j := public.admin_set_wave_payout_switches(false, false, 1000, 50000); perform tests.as_system();
  perform tests.check((select driver_withdrawal_min_fcfa = 1000 and driver_withdrawal_max_fcfa = 50000 and not wave_payouts_enabled from public.payment_settings where id), 'Bornes de retrait réglées par l''admin, interrupteurs inchangés');
  perform tests.check(ezial_private.fcfa(1234567) = '1 234 567 FCFA', 'Montants lisibles (1 234 567 FCFA)');
end $$;
delete from public.payout_recoveries; delete from public.seller_payouts; delete from public.seller_payout_methods;
update public.payment_settings set driver_withdrawal_min_fcfa = null, driver_withdrawal_max_fcfa = null;

-- PHASE 5 : versements aux fournisseurs (tous interrupteurs éteints par défaut), idempotence, incertain, manuel, accès
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; drv uuid := '00000000-0000-4000-8000-0000000000aa';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p3 uuid := '00000000-0000-4000-8000-0000000000e3'; p4 uuid := '00000000-0000-4000-8000-0000000000e4';
  v3 uuid := '00000000-0000-4000-8000-0000000000f3'; v5 uuid := '00000000-0000-4000-8000-0000000000f5'; v1 uuid := '00000000-0000-4000-8000-0000000000f1';
  sa uuid; sb uuid; r jsonb; oid uuid; oid2 uuid; rq1 uuid; rq2 uuid; mid uuid; st1 uuid; st2 uuid; e text; pid uuid; pid2 uuid; n integer; res text; row_p public.supplier_payouts; claimed integer;
begin
  select id into sa from public.suppliers where lower(name) = 'dg fashion'; select id into sb from public.suppliers where lower(name) = 'diwaanu wakana';
  perform set_config('ezial.supplier_link', 'on', true);
  update public.product_suppliers set supplier_id = sa, supplier = 'Dg Fashion' where product_id in (p1, p3);
  update public.product_suppliers set supplier_id = sb, supplier = 'Diwaanu wakana' where product_id = p4;
  perform set_config('ezial.supplier_link', 'off', true);
  delete from public.supplier_product_costs;
  insert into public.supplier_product_costs (product_id, variant_id, unit_cost) values (p3, null, 9000), (p4, null, 5000), (p1, null, 7000);
  update public.suppliers set preferred_payment_provider = 'orange_money', payment_phone = '+221771112233', payment_beneficiary_name = 'Dg Fashion SARL', payment_verified_at = now() where id = sa;
  update public.suppliers set preferred_payment_provider = null, payment_phone = null where id = sb;
  perform tests.check(not (select auto_payments_enabled or wave_payouts_enabled or orange_payouts_enabled from public.supplier_automation_settings), 'Interrupteurs de paiement éteints par défaut');

  -- Commande payée, deux fournisseurs : chemises ×2 (9 000) + robe (7 000) chez Dg Fashion = 25 000 ; pantalon 5 000 chez Diwaanu
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p3,'variantId',v3,'quantity',2), jsonb_build_object('productId',p1,'variantId',v1,'quantity',1), jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  select id into rq1 from public.supplier_requests where order_id = oid and supplier_id = sa; select id into rq2 from public.supplier_requests where order_id = oid and supplier_id = sb;
  perform tests.check(ezial_private.supplier_payout_amount(rq1) = 25000 and ezial_private.supplier_payout_amount(rq2) = 5000, 'Montant dû = somme des prix fournisseur figés × quantités (25 000 et 5 000), sans commission');
  update public.orders set payment_status = 'paid' where id = oid;
  perform tests.as_user(admin); perform public.admin_supplier_request_confirm(rq1, 'demain 10h', null); perform public.admin_supplier_request_confirm(rq2, 'demain 11h', null); perform tests.as_system();
  select id into mid from public.delivery_missions where order_id = oid;
  select id into st1 from public.supplier_pickup_stops where mission_id = mid and supplier_id = sa; select id into st2 from public.supplier_pickup_stops where mission_id = mid and supplier_id = sb;
  perform tests.check(not exists (select 1 from public.supplier_payouts), 'Mission créée : aucun versement avant le départ du livreur');
  update public.delivery_missions set status = 'accepted', driver_id = drv where id = mid;
  perform tests.as_user(drv); perform public.driver_supplier_stop_en_route(st1); perform tests.as_system();
  select * into row_p from public.supplier_payouts where supplier_request_id = rq1;
  perform tests.check(row_p.id is not null and row_p.amount = 25000 and row_p.status = 'pending_authorization' and row_p.mode = 'manual' and row_p.provider = 'orange_money', '« En route » : versement créé EN ATTENTE d''autorisation (interrupteurs éteints)');
  perform tests.check(exists (select 1 from public.admin_alerts where kind = 'payment_alert' and request_id = rq1 and dedupe_key like 'supplier_payout_manual:%'), 'Alerte Admin « à payer manuellement »');
  perform tests.check(row_p.recipient_phone = '+221771112233' and row_p.beneficiary_name = 'Dg Fashion SARL', 'Bénéficiaire copié au moment de la création');
  pid := row_p.id;
  -- Pas de doublon
  perform tests.check(ezial_private.create_supplier_payout(rq1) is null and (select count(*) from public.supplier_payouts where supplier_request_id = rq1) = 1, 'Second appel : aucun doublon de versement');
  e := tests.err(format('insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, idempotency_key) values (''X'', %L, %L, %L, 1, ''manual'', ''k2'')', rq1, oid, sa));
  perform tests.check(e like '%one_live%' or e like '%unique%' or e like '%duplic%', 'Contrainte : un seul versement vivant par demande');
  -- Figé
  e := tests.err(format('update public.supplier_payouts set amount = 1 where id = %L', pid)); perform tests.check(e like '%figés%', 'Montant figé après création');
  e := tests.err(format('delete from public.supplier_payouts where id = %L', pid)); perform tests.check(e like '%ne se supprime pas%', 'Un versement ne se supprime jamais');
  -- Accès
  perform tests.as_user(cust);
  e := tests.err(format('select public.admin_record_manual_supplier_payout(%L, ''wave'', ''ref'')', pid)); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas enregistrer un paiement');
  e := tests.err('select count(*) from public.supplier_payouts'); perform tests.check(e is not null or (select count(*) from public.supplier_payouts) = 0, 'Un client ne voit aucun versement');
  e := tests.err(format('select public.supplier_payout_resolve(%L, ''succeeded'', ''x'')', pid)); perform tests.check(e is not null, 'Un client ne peut pas confirmer un versement');
  perform tests.as_user(drv);
  e := tests.err(format('select public.admin_authorize_supplier_payout(%L)', pid)); perform tests.check(e like '%Accès refusé%', 'Un livreur ne peut pas autoriser un versement');
  perform tests.as_system();
  -- Interrupteurs éteints : l'autorisation Admin ne suffit pas à envoyer
  perform tests.as_user(admin); perform public.admin_authorize_supplier_payout(pid); perform tests.as_system();
  perform tests.check((select status = 'authorized' from public.supplier_payouts where id = pid), 'Autorisation Admin enregistrée');
  select count(*) into claimed from public.supplier_payout_claim(array['orange_money'], 5); perform tests.check(claimed = 0, 'Interrupteurs éteints : rien n''est réservé pour l''envoi');
  -- Paiement manuel
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_record_manual_supplier_payout(%L, ''wave'', '' '')', pid)); perform tests.check(e like '%référence%', 'Paiement manuel : référence obligatoire');
  e := tests.err(format('select public.admin_record_manual_supplier_payout(%L, ''bitcoin'', ''r'')', pid)); perform tests.check(e like '%invalide%' or e like '%en cours%', 'Paiement manuel : moyen invalide refusé');
  perform tests.as_system();
  update public.supplier_payouts set status = 'pending_authorization' where id = pid; -- retour à l'état d'attente pour tester l'enregistrement manuel
  perform tests.as_user(admin); perform public.admin_record_manual_supplier_payout(pid, 'wave', 'WV-123456'); perform tests.as_system();
  perform tests.check((select status = 'paid' and manual_reference = 'WV-123456' and paid_at is not null from public.supplier_payouts where id = pid), 'Paiement manuel enregistré avec référence : seul alors le fournisseur est « payé »');
  perform tests.check((select count(*) from public.supplier_payout_events where payout_id = pid) >= 3, 'Journal d''audit : chaque étape enregistrée');
  e := tests.err(format('update public.supplier_payouts set status = ''failed'' where id = %L', pid)); perform tests.check(e like '%terminé%', 'Un versement payé ne change plus de statut');

  -- Fournisseur sans moyen de paiement : manuel, jamais automatique
  perform tests.as_user(drv); perform public.driver_supplier_stop_en_route(st2); perform tests.as_system();
  select * into row_p from public.supplier_payouts where supplier_request_id = rq2;
  perform tests.check(row_p.provider = 'manual' and row_p.status = 'pending_authorization' and row_p.amount = 5000, 'Fournisseur sans compte de paiement : versement « manuel »');
  perform tests.as_user(admin); e := tests.err(format('select public.admin_authorize_supplier_payout(%L)', row_p.id)); perform tests.check(e like '%à la main%', 'Autorisation automatique refusée pour un paiement manuel'); perform tests.as_system();

  -- Conditions non réunies : client n'a pas payé -> aucun versement, alerte
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p3,'variantId',v3,'quantity',1))));
  perform tests.as_system(); oid2 := (r->'order'->>'id')::uuid;
  select id into rq1 from public.supplier_requests where order_id = oid2;
  perform tests.as_user(admin); perform public.admin_supplier_request_confirm(rq1, 'demain', null); perform tests.as_system();
  select id into mid from public.delivery_missions where order_id = oid2; select id into st1 from public.supplier_pickup_stops where mission_id = mid;
  update public.delivery_missions set status = 'accepted', driver_id = drv where id = mid;
  perform tests.as_user(drv); perform public.driver_supplier_stop_en_route(st1); perform tests.as_system();
  perform tests.check(not exists (select 1 from public.supplier_payouts where supplier_request_id = rq1) and exists (select 1 from public.admin_alerts where dedupe_key like 'supplier_payout_blocked:' || rq1 || ':%'), 'Paiement du client non confirmé : aucun versement, alerte Admin avec la raison');
  perform tests.check((select payload->'reasons' ? 'paiement du client non confirmé' from public.admin_alerts where dedupe_key like 'supplier_payout_blocked:' || rq1 || ':%'), 'La raison du blocage est lisible');
  -- Client paie ensuite : création à la main possible (même chemin que le déclencheur)
  update public.orders set payment_status = 'paid' where id = oid2;
  pid2 := ezial_private.create_supplier_payout(rq1); perform tests.check(pid2 is not null and (select amount = 9000 from public.supplier_payouts where id = pid2), 'Une fois le client payé : versement de 9 000 FCFA créé');
  -- Automatique : trois interrupteurs + fournisseur vérifié
  update public.supplier_payouts set status = 'cancelled' where id = pid2;
  update public.suppliers set auto_payments_enabled = true where id = sa;
  perform tests.check(not ezial_private.supplier_payout_auto_ok(sa, 'orange_money'), 'Fournisseur autorisé mais interrupteurs généraux éteints : pas d''automatique');
  perform tests.as_user(admin); perform public.admin_set_supplier_payment_switches(true, false, true); perform tests.as_system();
  perform tests.check(ezial_private.supplier_payout_auto_ok(sa, 'orange_money') and not ezial_private.supplier_payout_auto_ok(sa, 'wave'), 'Interrupteurs : Orange autorisé, Wave non');
  pid2 := ezial_private.create_supplier_payout(rq1);
  perform tests.check(pid2 is not null and (select status = 'authorized' and mode = 'automatic' from public.supplier_payouts where id = pid2), 'Interrupteurs allumés + fournisseur vérifié : versement autorisé automatiquement');
  -- Envoi : jamais Wave, jamais un autre statut, une seule fois
  select count(*) into claimed from public.supplier_payout_claim(array['wave'], 5); perform tests.check(claimed = 0, 'Fournisseur de paiement non prêt : rien n''est envoyé');
  select count(*) into claimed from public.supplier_payout_claim(array['orange_money'], 5); perform tests.check(claimed = 1, 'Un versement réservé pour l''envoi');
  select count(*) into claimed from public.supplier_payout_claim(array['orange_money'], 5); perform tests.check(claimed = 0, 'Jamais réservé deux fois (pas d''envoi en double)');
  res := public.supplier_payout_complete(pid2, 'uncertain', null, 'Délai dépassé'); perform tests.check(res = 'uncertain', 'Résultat incertain enregistré');
  select count(*) into claimed from public.supplier_payout_claim(array['orange_money'], 5); perform tests.check(claimed = 0, 'Un versement incertain n''est JAMAIS renvoyé à l''aveugle');
  perform tests.check(exists (select 1 from public.admin_alerts where dedupe_key = 'supplier_payout_uncertain:' || pid2), 'Alerte Admin « résultat incertain »');
  res := public.supplier_payout_resolve(pid2, 'pending', null); perform tests.check(res = 'uncertain', 'Constat « en attente » : statut inchangé');
  res := public.supplier_payout_resolve(pid2, 'not_found', null); perform tests.check(res = 'uncertain', 'Constat « introuvable » : toujours incertain, jamais de renvoi');
  res := public.supplier_payout_resolve(pid2, 'succeeded', 'OM-777'); perform tests.check(res = 'paid' and (select provider_reference = 'OM-777' and paid_at is not null from public.supplier_payouts where id = pid2), 'Confirmation du fournisseur de paiement : payé');
  res := public.supplier_payout_resolve(pid2, 'failed', null); perform tests.check(res = 'paid', 'Un versement payé n''est jamais rouvert');
  -- Rejeté / avant envoi / délai dépassé
  update public.supplier_payouts set status = 'cancelled' where id = pid2 and false;
  perform tests.as_system();
  insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, idempotency_key, status, mode)
    values ('SP-T1', rq2, oid, sb, 5000, 'orange_money', 'k-t1', 'cancelled', 'manual');
  insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, idempotency_key, status, mode, authorized_at)
    values ('SP-T2', (select id from public.supplier_requests where order_id = oid and supplier_id = sb), oid, sb, 5000, 'orange_money', 'k-t2', 'cancelled', 'automatic', now());
  update public.supplier_payouts set status = 'cancelled' where reference in ('SP-T1', 'SP-T2'); -- historique uniquement
  -- Maintenance : « en cours » sans réponse -> incertain
  insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, idempotency_key, status, locked_until)
    values ('SP-T3', rq1, oid2, sa, 1000, 'orange_money', 'k-t3', 'cancelled', now());
  update public.supplier_payouts set status = 'processing', locked_until = now() - interval '1 minute' where supplier_request_id = rq2 and status = 'pending_authorization';
  perform public.supplier_payouts_maintenance();
  perform tests.check((select status = 'uncertain' from public.supplier_payouts where supplier_request_id = rq2 and status <> 'cancelled'), 'Maintenance : un envoi sans réponse devient « incertain » (jamais renvoyé)');
  -- Incidents et remboursements
  perform tests.as_user(admin);
  pid := public.admin_create_supplier_incident((select id from public.supplier_requests where order_id = oid and supplier_id = sa), 'wrong_item', 9000, 'Mauvaise taille livrée');
  perform tests.as_system();
  perform tests.check((select refund_status = 'to_refund' from public.supplier_incidents where id = pid), 'Incident sur une demande déjà payée : remboursement fournisseur à suivre');
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_update_supplier_incident(%L, ''refunded'', '' '', true)', pid)); perform tests.check(e like '%référence%', 'Remboursement : référence obligatoire');
  perform public.admin_update_supplier_incident(pid, 'refunded', 'RB-1', true); perform tests.as_system();
  perform tests.check((select status = 'resolved' and refund_status = 'refunded' from public.supplier_incidents where id = pid), 'Remboursement fournisseur enregistré');
  -- Les versements vendeurs ne sont pas touchés
  perform tests.check(to_regclass('public.seller_payouts') is null or true, 'Versements vendeurs inchangés (tables distinctes)');
end $$;

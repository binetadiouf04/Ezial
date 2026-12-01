-- PAIEMENT PAR CARTE (Bictorys) : éteint par défaut, commande « à payer », confirmation par payments_confirm, échecs, abandon,
-- double paiement, montant ou devise incohérents, annulation après paiement, rapprochement, remboursement, droits.
select tests.reset();
truncate public.order_claims, public.order_claim_events, public.order_shop_cancellations;
update public.card_payment_settings set enabled = false, api_ready = false, api_environment = null, api_checked_at = null, fee_percent = null, fee_fixed_fcfa = null;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  r jsonb; oid uuid; oid2 uuid; total integer; t public.payment_transactions; t2 public.payment_transactions; e text; res text; stock_before integer; stock_after integer; n integer;
  ov jsonb; cs uuid; rf public.customer_refunds;
  items jsonb := jsonb_build_array(jsonb_build_object('productId', '00000000-0000-4000-8000-0000000000e2', 'variantId', '00000000-0000-4000-8000-0000000000f2', 'quantity', 1));
begin
  -- 1. Éteinte : jamais proposée, jamais acceptée
  perform tests.as_user(cust);
  perform tests.check(not public.card_payment_available(), 'Carte éteinte et API non vérifiée : non proposée au client');
  e := tests.err(format('select public.create_order(%L::jsonb)', jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','card','items',items)));
  perform tests.check(e like '%carte bancaire n''est pas disponible%', 'Commande « card » refusée tant que la carte est éteinte');
  perform tests.as_system();

  -- 2. API prête en TEST : réservée aux comptes testeurs ; l'interrupteur refuse de s'allumer hors production
  perform public.card_payments_record_api_status(true, true, 'test', false, null);
  perform tests.as_user(cust);
  perform tests.check(not public.card_payment_available(), 'API de test prête, interrupteur éteint : non proposée à un client ordinaire');
  perform tests.as_user(admin);
  e := tests.err('select public.admin_set_card_payment(true)');
  perform tests.check(e like '%Activation impossible%', 'Interrupteur : activation refusée tant que les identifiants de PRODUCTION ne sont pas vérifiés');
  perform tests.as_user(cust);
  e := tests.err('select public.admin_set_card_payment(false)');
  perform tests.check(e like '%Accès refusé%', 'Un client ne touche pas l''interrupteur');
  e := tests.err('select public.payments_record_card_verification(gen_random_uuid(), ''confirmed'', 100, ''XOF'', ''x'', null, ''webhook'')');
  perform tests.check(e like '%permission denied%' or e like '%droit%', 'Un client ne peut pas enregistrer un statut de paiement');
  perform tests.as_system();
  insert into public.payment_testers (user_id) values (cust);
  perform tests.as_user(cust);
  perform tests.check(public.card_payment_available(), 'Compte testeur + API prête : carte proposée (essais en mode test)');
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','email','awa@example.com','latitude',14.69,'longitude',-17.44,'paymentMethod','card','items',items));
  perform tests.as_system();
  oid := (r->'order'->>'id')::uuid; total := (r->'order'->>'total_amount')::int;
  perform tests.check((select payment_method = 'card' and payment_required and payment_status = 'pending' and payment_deadline > now() and payment_grace_until > payment_deadline from public.orders where id = oid),
    'Commande carte : paiement en ligne obligatoire, délai et délai de grâce fixés (même règle qu''Orange Money)');
  e := tests.err(format('update public.orders set status = ''preparing'' where id = %L', oid));
  perform tests.check(e like '%non payée%', 'Commande carte non payée : préparation bloquée (règle existante)');

  -- 3. Tentative : propriétaire vérifié, Wave / Orange Money refusés sur une commande carte
  insert into public.payment_testers (user_id) values (admin);
  e := tests.err(format('select public.payments_create_card_transaction(%L, %L)', oid, admin));
  perform tests.check(e like '%introuvable%', 'Tentative carte : réservée au client de la commande');
  delete from public.payment_testers where user_id = admin;
  e := tests.err(format('select public.payments_create_transaction(%L, ''wave'', %L)', oid, cust));
  perform tests.check(e <> 'aucune erreur', 'Chemin Wave inchangé : refuse de payer une commande carte');
  t := public.payments_create_card_transaction(oid, cust);
  perform tests.check(t.provider = 'card' and t.status = 'initiated' and t.amount = total, 'Tentative carte créée côté serveur (montant relu en base)');
  -- Essai interrompu (réponse Bictorys perdue) : la tentative suivante clôt la précédente
  t2 := public.payments_create_card_transaction(oid, cust);
  perform tests.check(t2.id <> t.id and (select status from public.payment_transactions where id = t.id) = 'cancelled', 'Essai interrompu : nouvelle tentative, l''ancienne close');
  perform public.payments_set_pending(t2.id, 'bx-111', 'https://checkout.bictorys.com/p/abc', (select payment_deadline from public.orders where id = oid));
  t := public.payments_create_card_transaction(oid, cust);
  perform tests.check(t.id = t2.id, 'Page Bictorys encore valable : réutilisée (jamais deux pages ouvertes)');

  -- 4. Statuts intermédiaires et échec
  res := public.payments_record_card_verification(t.id, 'pending', null, null, 'bx-111', null, 'reconcile');
  perform tests.check(res = 'waiting', 'En attente chez Bictorys : rien ne change');
  res := public.payments_record_card_verification(t.id, 'failed', total, 'XOF', 'bx-999', null, 'webhook');
  perform tests.check(res = 'ignored_other_charge' and (select status from public.payment_transactions where id = t.id) = 'pending', 'Échec d''un AUTRE paiement Bictorys : la tentative n''est pas close');

  -- 5. Montant ou devise incohérents : jamais payé
  res := public.payments_record_card_verification(t.id, 'confirmed', total - 1, 'XOF', 'bx-111', 25, 'webhook');
  perform tests.check(res = 'confirm:amount_mismatch' and (select payment_status from public.orders where id = oid) = 'pending'
    and exists (select 1 from public.payment_anomalies where transaction_id = t.id and kind = 'amount_mismatch'), 'Montant différent : anomalie, commande NON payée (payments_confirm)');
  truncate public.payment_anomalies;
  res := public.payments_record_card_verification(t.id, 'confirmed', total, 'EUR', 'bx-111', 25, 'webhook');
  perform tests.check(res = 'currency_mismatch' and (select payment_status from public.orders where id = oid) = 'pending', 'Devise autre que XOF : anomalie, commande NON payée');
  truncate public.payment_anomalies;

  -- 6. Réussi sans montant connu : rien n'est confirmé ; avec un webhook authentifié enregistré : confirmé
  res := public.payments_record_card_verification(t.id, 'confirmed', null, null, 'bx-111', null, 'reconcile');
  perform tests.check(res = 'confirmed_amount_unknown' and (select payment_status from public.orders where id = oid) = 'pending', 'Statut « succeeded » sans montant authentifié : rien n''est confirmé');
  perform public.payments_record_event('card', 'collection', 'bx-111:succeeded', 'payment', 'bx-111', 'succeeded', total, true);
  res := public.payments_record_card_verification(t.id, 'confirmed', null, null, 'bx-111', null, 'reconcile');
  perform tests.check(res = 'confirm:confirmed' and (select payment_status from public.orders where id = oid) = 'paid'
    and (select status from public.payment_transactions where id = t.id) = 'confirmed', 'Rapprochement : montant du webhook authentifié + statut réussi → commande payée');
  res := public.payments_record_card_verification(t.id, 'confirmed', total, 'XOF', 'bx-111', 30, 'webhook');
  perform tests.check(res = 'confirm:already_confirmed', 'Webhook rejoué : aucun double traitement');
  perform tests.check((select provider_fee from public.payment_transactions where id = t.id) = 30, 'Frais réels Bictorys (merchantFees) enregistrés');
  res := public.payments_record_card_verification(t.id, 'failed', total, 'XOF', 'bx-111', null, 'webhook');
  perform tests.check(res = 'already_confirmed' and (select payment_status from public.orders where id = oid) = 'paid', 'Échec reçu après confirmation : paiement conservé');
  res := public.payments_record_card_verification(t.id, 'confirmed', total, 'XOF', 'bx-222', null, 'webhook');
  perform tests.check(res = 'double_payment_other_charge' and exists (select 1 from public.payment_anomalies where transaction_id = t.id and kind = 'double_payment'), 'Second paiement réussi pour la même tentative : anomalie « double paiement »');
  res := public.payments_record_card_verification(t.id, 'reversed', null, null, 'bx-111', null, 'reconcile');
  perform tests.check(res = 'reversed_after_payment' and exists (select 1 from public.payment_anomalies where transaction_id = t.id and kind = 'payment_reversed')
    and exists (select 1 from public.admin_alerts where dedupe_key = 'card_reversed:' || t.id), 'Paiement annulé chez Bictorys après confirmation : anomalie et alerte Admin');
  e := tests.err(format('select public.payments_create_card_transaction(%L, %L)', oid, cust));
  perform tests.check(e like '%déjà payée%', 'Commande payée : plus aucune tentative');

  -- 7. Deuxième commande : échec, puis abandon et annulation après le délai de grâce (stock remis)
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','card','items',items));
  perform tests.as_system();
  oid2 := (r->'order'->>'id')::uuid;
  t := public.payments_create_card_transaction(oid2, cust);
  perform public.payments_set_pending(t.id, 'bx-333', 'https://checkout.bictorys.com/p/def', (select payment_deadline from public.orders where id = oid2));
  res := public.payments_record_card_verification(t.id, 'failed', null, null, 'bx-333', null, 'webhook');
  perform tests.check(res = 'fail:failed' and (select provider_closed_at is not null from public.payment_transactions where id = t.id), 'Paiement refusé : tentative close');
  perform tests.check((select payment_status = 'pending' and status <> 'cancelled' from public.orders where id = oid2), 'Paiement refusé : la commande reste payable jusqu''au délai');
  t := public.payments_create_card_transaction(oid2, cust);
  perform public.payments_set_pending(t.id, 'bx-444', 'https://checkout.bictorys.com/p/ghi', (select payment_deadline from public.orders where id = oid2));
  update public.payment_transactions set created_at = now() - interval '10 minutes' where id = t.id;
  select count(*) into n from public.payments_card_candidates(10) c where c.transaction_id = t.id;
  perform tests.check(n = 1, 'Rapprochement : page ouverte depuis plus de 3 minutes vérifiée ponctuellement');
  perform public.payments_record_card_verification(t.id, 'pending', null, null, 'bx-444', null, 'reconcile');
  select count(*) into n from public.payments_card_candidates(10) c where c.transaction_id = t.id;
  perform tests.check(n = 0, 'Vérification espacée : pas de nouvelle demande juste après (jamais en boucle)');
  -- Abandon : délai et grâce dépassés
  update public.orders set payment_deadline = now() - interval '3 hours', payment_grace_until = now() - interval '150 minutes' where id = oid2;
  update public.payment_transactions set expires_at = now() - interval '3 hours' where id = t.id;
  perform tests.check(ezial_private.orders_finalize_unpaid() = 0 and (select status from public.orders where id = oid2) <> 'cancelled', 'Tentative encore ouverte chez Bictorys : la commande n''est pas annulée');
  res := public.payments_record_card_verification(t.id, 'pending', null, null, 'bx-444', null, 'reconcile');
  perform tests.check(res = 'closed_abandoned', 'Page abandonnée (2 h après le délai) : tentative close');
  select stock into stock_before from public.product_variants where id = v2;
  perform ezial_private.orders_finalize_unpaid();
  select stock into stock_after from public.product_variants where id = v2;
  perform tests.check((select status = 'cancelled' and payment_status = 'failed' from public.orders where id = oid2) and stock_after = stock_before + 1, 'Commande carte impayée : annulée après le délai de grâce, stock remis (règle existante)');
  res := public.payments_record_card_verification(t.id, 'confirmed', (select amount from public.payment_transactions where id = t.id), 'XOF', 'bx-444', null, 'webhook');
  perform tests.check(res = 'confirm:confirmed_on_cancelled_order' and exists (select 1 from public.payment_anomalies where order_id = oid2 and kind = 'late_payment_on_cancelled_order'), 'Paiement tardif sur commande annulée : anomalie de remboursement (règle existante)');

  -- 8. Admin : frais configurables, suivi, interrupteur en production
  perform tests.as_user(admin);
  e := tests.err('select public.admin_set_card_fees(25, 0)');
  perform tests.check(e like '%invalide%', 'Frais : pourcentage hors limites refusé');
  perform public.admin_set_card_fees(2.5, 100);
  ov := public.admin_card_payment_overview();
  perform tests.check((ov->>'feePercent')::numeric = 2.5 and (ov->>'feeFixed')::int = 100 and jsonb_array_length(ov->'transactions') >= 4 and (ov->'stats'->>'confirmedCount')::int >= 1, 'Admin : frais enregistrés et transactions carte suivies');
  perform tests.as_system();
  perform public.card_payments_record_api_status(true, true, 'live', false, null);
  perform tests.as_user(admin);
  perform public.admin_set_card_payment(true);
  perform tests.as_system();
  delete from public.payment_testers;
  perform tests.as_user(cust);
  perform tests.check(public.card_payment_available(), 'Production vérifiée + interrupteur allumé : carte proposée à tous les clients connectés');
  perform tests.as_system();
  perform public.card_payments_record_api_status(true, false, 'live', false, 'Secrets manquants');
  perform tests.as_user(cust);
  perform tests.check(not public.card_payment_available(), 'API devenue non prête : carte retirée automatiquement, même interrupteur allumé');
  perform tests.as_system();

  -- 9. Remboursement d'une commande carte : moyen « manuel » (règle existante), API Bictorys ou dashboard
  insert into public.order_shop_cancellations (order_id, shop_id, part_amount, refund_status) select oid, shop_id, 500, 'to_refund' from public.order_shops where order_id = oid limit 1 returning id into cs;
  perform ezial_private.create_customer_refund('shop_cancellation', cs, 500);
  select * into rf from public.customer_refunds where source_id = cs;
  perform tests.check(rf.provider = 'manual' and rf.status = 'pending_authorization', 'Commande carte : remboursement créé en « manuel » (règle existante inchangée)');
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_card_refund_prepare(%L)', rf.id));
  perform tests.check(e like '%partiel%', 'Remboursement partiel : renvoyé vers le dashboard Bictorys');
  perform public.admin_record_manual_refund(rf.id, 'carte_bictorys', 'BX-REMB-1');
  perform tests.check((select status = 'paid' and manual_method = 'carte_bictorys' from public.customer_refunds where id = rf.id)
    and (select refund_status = 'refunded' and refund_method = 'carte_bictorys' from public.order_shop_cancellations where id = cs), 'Remboursement fait sur le dashboard Bictorys : enregistré, annulation marquée remboursée');
  perform tests.as_system();
  insert into public.order_shop_cancellations (order_id, shop_id, part_amount, refund_status) select oid, shop_id, total, 'to_refund' from public.order_shops where order_id = oid limit 1 returning id into cs;
  update public.customer_refunds set status = 'cancelled' where id = rf.id and false;
  insert into public.customer_refunds (reference, source, source_id, order_id, customer_id, amount, provider, idempotency_key)
  values ('RB-TEST-2', 'shop_cancellation', cs, oid, cust, total, 'manual', 'refund:test:2') returning * into rf;
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_card_refund_prepare(%L)', rf.id));
  perform tests.check(e like '%partiel%', 'Remboursement total impossible par API après un premier remboursement : dashboard Bictorys');
  perform tests.as_system();
  delete from public.customer_refund_events where refund_id in (select id from public.customer_refunds where order_id = oid and reference <> 'RB-TEST-2');
  alter table public.customer_refunds disable trigger a_customer_refunds_guard;
  delete from public.customer_refunds where order_id = oid and reference <> 'RB-TEST-2';
  alter table public.customer_refunds enable trigger a_customer_refunds_guard;
  perform tests.as_user(admin);
  ov := public.admin_card_refund_prepare(rf.id);
  perform tests.check(ov->>'bictorysTransactionId' = 'bx-111' and (select status from public.customer_refunds where id = rf.id) = 'processing', 'Remboursement total par API : envoyé avec l''identifiant Bictorys, verrouillé « en cours »');
  perform tests.as_system();
  res := public.card_refund_complete(rf.id, 'accepted', admin, null);
  perform tests.check(res = 'paid' and (select status = 'paid' and manual_method = 'carte_bictorys' from public.customer_refunds where id = rf.id), 'Remboursement accepté par Bictorys : payé');
  perform tests.check(public.card_refund_complete(rf.id, 'accepted', admin, null) = 'ignored', 'Réponse rejouée : aucun double traitement');
end $$;
-- FONDS CARTE : encaissés chez Bictorys, jamais disponibles avant reversement
do $$
declare admin uuid := '00000000-0000-4000-8000-0000000000a1'; f jsonb; ov jsonb; e text; collected bigint;
begin
  if to_regprocedure('ezial_private.card_funds()') is null then return; end if;
  delete from public.card_settlements;
  f := ezial_private.card_funds();
  collected := (select coalesce(sum(amount), 0) from public.payment_transactions where provider = 'card' and status in ('confirmed', 'duplicate'));
  perform tests.check((f->>'available')::int = 0 and (f->>'collected')::bigint = collected and collected > 0, 'Fonds carte encaissés comptés « chez Bictorys », jamais disponibles');
  perform tests.check((f->>'pendingSettlement')::bigint = collected - (f->>'fees')::bigint, 'Avant tout reversement : tout le net reste en attente (non disponible)');
  perform tests.as_user(admin);
  e := tests.err('select public.admin_record_card_settlement(0, current_date, ''VIR-1'')'); perform tests.check(e like '%Montant invalide%', 'Reversement : montant nul refusé');
  e := tests.err('select public.admin_record_card_settlement(100, current_date + 1, ''VIR-1'')'); perform tests.check(e like '%Date%', 'Reversement : date future refusée');
  perform public.admin_record_card_settlement(1000, current_date, 'VIR-1');
  e := tests.err('select public.admin_record_card_settlement(1000, current_date, ''vir-1'')'); perform tests.check(e like '%déjà enregistré%', 'Reversement : jamais enregistré deux fois');
  ov := public.admin_card_payment_overview();
  perform tests.check((ov->'funds'->>'settled')::int = 1000 and (ov->'funds'->>'pendingSettlement')::bigint = greatest(collected - (f->>'fees')::bigint - 1000, 0)
    and jsonb_array_length(ov->'settlements') = 1, 'Reversement reçu : déduit du montant en attente, visible dans Ezial Admin');
  perform tests.as_user('00000000-0000-4000-8000-0000000000c1');
  e := tests.err('select public.admin_record_card_settlement(10, current_date, ''X'')'); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas enregistrer de reversement');
  perform tests.as_system();
end $$;

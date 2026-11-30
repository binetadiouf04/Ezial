-- REMBOURSEMENTS CLIENTS : moyen initial, automatique seulement si tout est allumé, incertain jamais renvoyé, synchronisation réclamation / annulation
select tests.reset();
truncate public.order_claims, public.order_claim_events, public.order_shop_cancellations;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  r jsonb; oid uuid; oid2 uuid; oid3 uuid; item uuid; cl uuid; cl2 uuid; rf public.customer_refunds; rid uuid; e text; n integer; res text; claimed integer; ca uuid; total integer;
begin
  perform tests.check(not (select auto_enabled or orange_enabled or wave_enabled from public.refund_settings), 'Interrupteurs de remboursement éteints par défaut');
  -- Commande payée par Wave
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',2))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid; total := (r->'order'->>'total_amount')::int;
  update public.orders set payment_status = 'paid', payment_method = 'wave' where id = oid;
  select id into item from public.order_items where order_id = oid limit 1;
  insert into public.order_claims (order_id, order_item_id) values (oid, item) returning id into cl;
  update public.order_claims set status = 'en_cours_examen' where id = cl;
  perform tests.check(not exists (select 1 from public.customer_refunds), 'Réclamation non approuvée : aucun remboursement');
  update public.order_claims set status = 'approuvee' where id = cl;
  select * into rf from public.customer_refunds where source = 'claim' and source_id = cl;
  perform tests.check(rf.id is not null and rf.provider = 'wave' and rf.status = 'pending_authorization' and rf.mode = 'manual' and rf.amount = (select line_total from public.order_items where id = item) and rf.recipient_phone = '+221771234567', 'Approbation : remboursement créé par le moyen INITIAL (Wave), numéro de la commande, en attente');
  perform tests.check(exists (select 1 from public.admin_alerts where dedupe_key = 'refund_manual:' || rf.id), 'Alerte Admin « à rembourser »');
  update public.order_claims set status = 'en_cours_paiement' where id = cl; update public.order_claims set status = 'approuvee' where id = cl;
  perform tests.check((select count(*) from public.customer_refunds where source_id = cl) = 1, 'Pas de doublon si la réclamation repasse « approuvée »');
  rid := rf.id;
  -- Figé, droits
  e := tests.err(format('update public.customer_refunds set amount = 1 where id = %L', rid)); perform tests.check(e like '%figés%', 'Montant figé');
  e := tests.err(format('delete from public.customer_refunds where id = %L', rid)); perform tests.check(e like '%ne se supprime pas%', 'Un remboursement ne se supprime jamais');
  perform tests.as_user(cust);
  e := tests.err(format('select public.admin_authorize_customer_refund(%L)', rid)); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas autoriser');
  e := tests.err('select public.admin_customer_refunds()'); perform tests.check(e like '%Accès refusé%', 'Un client ne lit pas les remboursements');
  perform tests.as_system();
  -- Wave : jamais automatique (même interrupteurs allumés, adaptateur indisponible côté envoi), numéro modifiable avant autorisation
  perform tests.as_user(admin);
  perform public.admin_set_refund_switches(true, true, false, 25000);
  e := tests.err(format('select public.admin_set_refund_recipient(%L, ''12'')', rid)); perform tests.check(e like '%invalide%', 'Numéro invalide refusé');
  perform public.admin_set_refund_recipient(rid, '78 765 43 21');
  perform tests.check((select recipient_phone = '+221787654321' from public.customer_refunds where id = rid), 'Numéro corrigé par l''administration avant autorisation');
  e := tests.err(format('select public.admin_record_manual_refund(%L, ''wave'', '' '')', rid)); perform tests.check(e like '%référence%', 'Remboursement manuel : référence obligatoire');
  perform public.admin_record_manual_refund(rid, 'wave', 'WV-REMB-1');
  perform tests.as_system();
  perform tests.check((select status = 'paid' from public.customer_refunds where id = rid) and (select status = 'remboursee' and refund_amount = (select amount from public.customer_refunds where id = rid) from public.order_claims where id = cl), 'Remboursement manuel enregistré : réclamation passée « remboursée » avec le montant');
  perform tests.check((select count(*) from public.order_claim_events where claim_id = cl and new_status = 'remboursee') = 1, 'Historique de la réclamation complété');
  -- Plafond : le reste remboursable de la commande
  insert into public.order_claims (order_id, order_item_id) values (oid, item) returning id into cl2;
  perform tests.as_user(admin); perform public.admin_set_refund_switches(false, false, false, 25000); perform tests.as_system();
  update public.orders set total_amount = (select amount from public.customer_refunds where id = rid) where id = oid;
  update public.order_claims set status = 'approuvee' where id = cl2;
  perform tests.check(exists (select 1 from public.admin_alerts where dedupe_key like 'refund_blocked:claim:' || cl2 || ':%') and not exists (select 1 from public.customer_refunds where source_id = cl2), 'Remboursement supérieur au reste remboursable : bloqué avec alerte (jamais de sur-remboursement)');
  update public.orders set total_amount = total where id = oid;
  -- Paiement initial non confirmé
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system(); oid2 := (r->'order'->>'id')::uuid;
  insert into public.order_claims (order_id, order_item_id) values (oid2, (select id from public.order_items where order_id = oid2 limit 1)) returning id into ca;
  update public.order_claims set status = 'approuvee' where id = ca;
  perform tests.check(not exists (select 1 from public.customer_refunds where order_id = oid2) and exists (select 1 from public.admin_alerts where dedupe_key like 'refund_blocked:claim:' || ca || ':%'), 'Paiement initial non confirmé : aucun remboursement, alerte');
  -- Automatique : Orange Money, interrupteurs allumés, sous le plafond
  update public.orders set payment_status = 'paid', payment_method = 'orange_money' where id = oid2;
  perform tests.as_user(admin); perform public.admin_set_refund_switches(true, true, false, 25000); perform tests.as_system();
  update public.order_claims set status = 'en_cours_examen' where id = ca; update public.order_claims set status = 'approuvee' where id = ca;
  select * into rf from public.customer_refunds where source_id = ca;
  perform tests.check(rf.id is not null and rf.provider = 'orange_money' and rf.status = 'authorized' and rf.mode = 'automatic', 'Orange Money + interrupteurs allumés + sous le plafond : autorisé automatiquement à l''approbation');
  rid := rf.id;
  select count(*) into claimed from public.customer_refund_claim(array['wave'], 5); perform tests.check(claimed = 0, 'Fournisseur de paiement non prêt : rien n''est envoyé');
  select count(*) into claimed from public.customer_refund_claim(array['orange_money'], 5); perform tests.check(claimed = 1, 'Un remboursement réservé pour l''envoi');
  select count(*) into claimed from public.customer_refund_claim(array['orange_money'], 5); perform tests.check(claimed = 0, 'Jamais réservé deux fois');
  res := public.customer_refund_complete(rid, 'uncertain', null, 'Délai dépassé'); perform tests.check(res = 'uncertain', 'Résultat incertain enregistré');
  select count(*) into claimed from public.customer_refund_claim(array['orange_money'], 5); perform tests.check(claimed = 0, 'Un remboursement incertain n''est JAMAIS renvoyé');
  res := public.customer_refund_resolve(rid, 'not_found', null); perform tests.check(res = 'uncertain', 'Constat « introuvable » : toujours incertain');
  res := public.customer_refund_resolve(rid, 'succeeded', 'OM-RB-9'); perform tests.check(res = 'paid' and (select status = 'remboursee' from public.order_claims where id = ca), 'Confirmation du fournisseur de paiement : payé et réclamation « remboursée »');
  res := public.customer_refund_resolve(rid, 'failed', null); perform tests.check(res = 'paid', 'Un remboursement payé n''est jamais rouvert');
  -- Plafond automatique dépassé : reste en attente
  perform tests.as_user(admin); perform public.admin_set_refund_switches(true, true, false, 100); perform tests.as_system();
  perform tests.check(not ezial_private.refund_auto_ok('orange_money', 5000, '+221771234567') and ezial_private.refund_auto_ok('orange_money', 100, '+221771234567'), 'Au-dessus du plafond automatique : validation manuelle');
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',4))));
  perform tests.as_system(); oid3 := (r->'order'->>'id')::uuid;
  update public.orders set payment_status = 'paid', payment_method = 'wave' where id = oid3;
  -- Annulation boutique : même file, et l'ancien circuit manuel annule l'envoi en attente
  perform tests.as_user(admin); perform public.admin_set_refund_switches(false, false, false, 25000); perform tests.as_system();
  insert into public.order_shop_cancellations (order_id, shop_id, part_amount, refund_status, reason) values (oid3, '00000000-0000-4000-8000-0000000000b1', 1000, 'to_refund', 'out_of_stock') returning id into rid;
  select * into rf from public.customer_refunds where source = 'shop_cancellation' and source_id = rid;
  perform tests.check(rf.id is not null and rf.amount = 1000 and rf.status = 'pending_authorization', 'Annulation par la boutique d''une part payée : remboursement créé');
  update public.order_shop_cancellations set refund_status = 'refunded', refunded_at = now(), refund_method = 'wave' where id = rid;
  perform tests.check((select status = 'cancelled' from public.customer_refunds where id = rf.id), 'Remboursé par l''ancien circuit : l''envoi en attente est annulé (pas de double remboursement)');
  -- Annulation payée via le nouveau circuit
  insert into public.order_shop_cancellations (order_id, shop_id, part_amount, refund_status, reason) values (oid3, '00000000-0000-4000-8000-0000000000b1', 500, 'to_refund', 'out_of_stock') returning id into rid;
  select * into rf from public.customer_refunds where source = 'shop_cancellation' and source_id = rid;
  perform tests.as_user(admin); perform public.admin_record_manual_refund(rf.id, 'orange_money', 'OM-77'); perform tests.as_system();
  perform tests.check((select refund_status = 'refunded' and refund_method = 'orange_money' and refund_reference = 'OM-77' from public.order_shop_cancellations where id = rid), 'Remboursement manuel : annulation passée « remboursée » avec moyen et référence');
  -- Maintenance : « en cours » sans réponse devient incertain
  insert into public.order_shop_cancellations (order_id, shop_id, part_amount, refund_status, reason) values (oid3, '00000000-0000-4000-8000-0000000000b1', 200, 'to_refund', 'out_of_stock') returning id into rid;
  select * into rf from public.customer_refunds where source_id = rid;
  update public.customer_refunds set status = 'processing', locked_until = now() - interval '1 minute' where id = rf.id;
  perform public.customer_refunds_maintenance();
  perform tests.check((select status = 'uncertain' from public.customer_refunds where id = rf.id), 'Maintenance : envoi sans réponse devenu « incertain »');
end $$;

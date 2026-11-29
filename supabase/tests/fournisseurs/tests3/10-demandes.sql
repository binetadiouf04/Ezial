-- PHASE 3 : demandes aux fournisseurs, rappel 2 h, alerte 4 h, réponses entrantes, interrupteurs éteints
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; own uuid := '00000000-0000-4000-8000-0000000000d1';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p3 uuid := '00000000-0000-4000-8000-0000000000e3'; p4 uuid := '00000000-0000-4000-8000-0000000000e4';
  v1 uuid := '00000000-0000-4000-8000-0000000000f1'; v3 uuid := '00000000-0000-4000-8000-0000000000f3'; v5 uuid := '00000000-0000-4000-8000-0000000000f5';
  sa uuid; sb uuid; r jsonb; oid uuid; rq public.supplier_requests; rq2 public.supplier_requests; e text; ctx jsonb; ob uuid; res jsonb; n integer; txt text;
begin
  select id into sa from public.suppliers where lower(name) = 'dg fashion'; select id into sb from public.suppliers where lower(name) = 'diwaanu wakana';
  perform set_config('ezial.supplier_link', 'on', true);
  update public.product_suppliers set supplier_id = sa, supplier = 'Dg Fashion' where product_id in (p1, p3);
  update public.product_suppliers set supplier_id = sb, supplier = 'Diwaanu wakana' where product_id = p4;
  perform set_config('ezial.supplier_link', 'off', true);
  update public.suppliers set whatsapp_phone = '77 111 22 33' where id = sa;
  update public.suppliers set whatsapp_phone = null, phone = null where id = sb;
  perform tests.check(not (select whatsapp_enabled or reminders_enabled or auto_payments_enabled or wave_payouts_enabled or orange_payouts_enabled from public.supplier_automation_settings), 'Tous les interrupteurs sont éteints par défaut');

  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p3,'variantId',v3,'quantity',2), jsonb_build_object('productId',p1,'variantId',v1,'quantity',1), jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select count(*) from public.supplier_requests where order_id = oid) = 2, 'Une demande par fournisseur (2 fournisseurs, 3 articles)');
  select * into rq from public.supplier_requests where order_id = oid and supplier_id = sa; select * into rq2 from public.supplier_requests where order_id = oid and supplier_id = sb;
  perform tests.check((select count(*) from public.supplier_request_lines where request_id = rq.id) = 2 and rq.status = 'to_send' and rq.supplier_whatsapp = '+221771112233', 'Demande groupée par fournisseur : 2 lignes, numéro normalisé, statut « à envoyer »');
  perform tests.check(rq.reference <> rq2.reference, 'Références de demande distinctes par fournisseur');
  -- Interrupteur éteint : rien n'est mis en file
  perform public.supplier_requests_maintenance();
  perform tests.check((select count(*) from public.supplier_outbound) = 0, 'Interrupteur éteint : aucun envoi mis en file');
  -- Accès : un client ne lit rien, anon non plus
  perform tests.as_user(cust);
  e := tests.err('select count(*) from public.supplier_requests'); perform tests.check(e is not null or (select count(*) from public.supplier_requests) = 0, 'Un client ne voit aucune demande fournisseur');
  e := tests.err('select public.admin_open_alerts()'); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas lire les alertes Admin');
  e := tests.err(format('select public.admin_supplier_request_confirm(%L, ''lundi'')', rq.id)); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas confirmer une demande');
  e := tests.err('select public.supplier_record_inbound(''x'', ''+221771112233'', ''oui'', ''{}''::jsonb)'); perform tests.check(e is not null, 'Un client ne peut pas enregistrer une réponse entrante');
  perform tests.as_system();

  -- Envoi automatique allumé
  perform tests.as_user(admin); perform public.admin_set_supplier_automation(true, true); perform tests.as_system();
  perform public.supplier_requests_maintenance();
  perform tests.check((select count(*) from public.supplier_outbound where kind = 'request') = 1, 'Interrupteur allumé : une demande en file (le fournisseur sans WhatsApp est exclu)');
  select id into ob from public.supplier_outbound where request_id = rq.id and kind = 'request';
  perform public.supplier_outbound_claim(5);
  ctx := public.supplier_outbound_context(ob);
  perform tests.check((ctx->>'relevant')::boolean and ctx->>'to' = '+221771112233' and jsonb_array_length(ctx->'items') = 2, 'Contexte du message : destinataire et 2 produits');
  txt := ctx::text;
  perform tests.check(txt not like '%Awa%' and txt not like '%771234567%' and txt not like '%price%' and txt not like '%unit_price%' and txt not like '%total%' and ctx->'items'->0 ? 'imagePath', 'Le message ne contient ni client, ni téléphone, ni prix de vente ; la photo est jointe');
  perform tests.check(public.supplier_outbound_complete(ob, 'sent', 'wamid.1', null) = 'sent', 'Envoi enregistré');
  perform tests.check((select status = 'awaiting_reply' and first_sent_at is not null and contact_mode = 'whatsapp' from public.supplier_requests where id = rq.id), 'Premier envoi : statut « en attente de réponse », heure enregistrée');
  perform tests.check(public.supplier_outbound_complete(ob, 'sent', 'wamid.1', null) = 'sent', 'Idempotent : second complete sans effet');
  -- Rappel à 2 h
  update public.supplier_requests set first_sent_at = now() - interval '119 minutes' where id = rq.id; perform public.supplier_requests_maintenance();
  perform tests.check((select count(*) from public.supplier_outbound where kind = 'reminder') = 0, 'Pas de rappel avant 2 h');
  update public.supplier_requests set first_sent_at = now() - interval '121 minutes' where id = rq.id; perform public.supplier_requests_maintenance(); perform public.supplier_requests_maintenance();
  perform tests.check((select count(*) from public.supplier_outbound where kind = 'reminder' and request_id = rq.id) = 1, 'Rappel à 2 h : un seul, même si la maintenance repasse');
  select id into ob from public.supplier_outbound where request_id = rq.id and kind = 'reminder';
  perform public.supplier_outbound_claim(5); perform public.supplier_outbound_complete(ob, 'sent', 'wamid.2', null);
  perform public.supplier_requests_maintenance();
  perform tests.check((select count(*) from public.supplier_outbound where request_id = rq.id) = 2, 'Jamais plus de 2 messages sortants par demande');
  -- 4 h : aucune relance, alerte Admin avec tout le nécessaire
  update public.supplier_requests set first_sent_at = now() - interval '241 minutes' where id = rq.id; perform public.supplier_requests_maintenance(); perform public.supplier_requests_maintenance();
  perform tests.check((select status = 'no_reply' from public.supplier_requests where id = rq.id) and (select count(*) from public.admin_alerts where kind = 'supplier_no_reply' and request_id = rq.id) = 1, 'À 4 h : alerte « sans réponse » unique, plus aucun message');
  select count(*) into n from public.supplier_outbound where request_id = rq.id; perform tests.check(n = 2, 'Aucun message après 4 h');
  perform tests.check((select payload ? 'supplierName' and payload ? 'phone' and payload ? 'reference' and payload ? 'products' and payload ? 'firstSentAt' and payload ? 'reminderSentAt' and payload ? 'elapsedMinutes' from public.admin_alerts where request_id = rq.id and kind = 'supplier_no_reply'), 'Alerte : nom, téléphone, référence, produits, heures d''envoi et de rappel, temps écoulé');
  -- Réponse tardive : conservée telle quelle
  res := public.supplier_record_inbound('wamid.in1', '+221 77 111 22 33', 'Oui dispo, demain 10h', '{"intent":"available","confidence":"high","slotText":"demain 10h"}'::jsonb);
  perform tests.check(res->>'status' = 'confirmed' and (select slot_text = 'demain 10h' and confirmed_at is not null from public.supplier_requests where id = rq.id), 'Réponse claire « disponible » : confirmée avec le créneau');
  perform tests.check((select body = 'Oui dispo, demain 10h' from public.supplier_messages where provider_message_id = 'wamid.in1'), 'Texte original de la réponse conservé');
  res := public.supplier_record_inbound('wamid.in1', '+221771112233', 'Oui dispo, demain 10h', '{"intent":"available","confidence":"high"}'::jsonb);
  perform tests.check((res->>'duplicate')::boolean and (select count(*) from public.supplier_messages where provider_message_id = 'wamid.in1') = 1, 'Réponse reçue deux fois (webhook rejoué) : traitée une seule fois');

  -- Réponse ambiguë et indisponible sur la seconde demande (fournisseur sans WhatsApp : contacté à la main)
  perform tests.as_user(admin); perform public.admin_supplier_request_mark_contacted(rq2.id); perform tests.as_system();
  perform tests.check((select status = 'awaiting_reply' and contact_mode = 'manual' and first_sent_at is not null from public.supplier_requests where id = rq2.id), 'Repli manuel : contact noté à la main, délais démarrés');
  update public.supplier_requests set supplier_whatsapp = '+221772223344' where id = rq2.id;
  res := public.supplier_record_inbound('wamid.in2', '+221772223344', 'Peut-être, je regarde', '{"intent":"ambiguous","confidence":"low"}'::jsonb);
  perform tests.check(res->>'status' = 'needs_review' and (select count(*) from public.admin_alerts where kind = 'supplier_ambiguous_reply' and request_id = rq2.id) = 1, 'Réponse ambiguë : alerte Admin, aucune confirmation automatique');
  res := public.supplier_record_inbound('wamid.in3', '+221772223344', 'Dama amul', '{"intent":"available","confidence":"low"}'::jsonb);
  perform tests.check(res->>'status' = 'needs_review' and (select status <> 'confirmed' from public.supplier_requests where id = rq2.id), 'Disponible mais confiance faible : jamais confirmé');
  res := public.supplier_record_inbound('wamid.in4', '+221772223344', 'Non plus en stock', '{"intent":"unavailable","confidence":"high"}'::jsonb);
  perform tests.check(res->>'status' = 'unavailable' and (select count(*) from public.admin_alerts where kind = 'supplier_unavailable' and request_id = rq2.id) = 1, 'Indisponible : alerte Admin (le remplacement reste une décision humaine)');
  res := public.supplier_record_inbound('wamid.in5', '+221700000000', 'Bonjour', '{}'::jsonb);
  perform tests.check(not (res->>'matched')::boolean and (select count(*) from public.admin_alerts where kind = 'supplier_unknown_sender') = 1, 'Expéditeur inconnu : message gardé, alerte Admin');
  -- Un rappel en attente est annulé par une réponse
  insert into public.supplier_requests (order_id, supplier_id, reference, supplier_name, supplier_whatsapp, status, first_sent_at, contact_mode)
    values (oid, (select id from public.suppliers where name not in ('Dg Fashion', 'Diwaanu wakana') limit 1), 'T-R', 'Autre', '+221773334455', 'awaiting_reply', now() - interval '130 minutes', 'whatsapp')
    on conflict do nothing;
  perform public.supplier_requests_maintenance();
  perform public.supplier_record_inbound('wamid.in6', '+221773334455', 'ok', '{"intent":"ambiguous","confidence":"low"}'::jsonb);
  perform tests.check(coalesce((select bool_and(o.status = 'skipped') from public.supplier_outbound o join public.supplier_requests q on q.id = o.request_id where q.reference = 'T-R' and o.kind = 'reminder'), true), 'Toute réponse annule le rappel en attente');
  -- Actions Admin
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_supplier_request_confirm(%L, ''  '')', rq2.id)); perform tests.check(e like '%créneau%', 'Confirmation manuelle : créneau obligatoire');
  perform public.admin_supplier_request_confirm(rq2.id, 'jeudi 15h', null);
  perform tests.check((select status = 'confirmed' and slot_text = 'jeudi 15h' from public.supplier_requests where id = rq2.id), 'Confirmation manuelle par l''administration');
  perform tests.check(jsonb_array_length(public.admin_open_alerts()) >= 2 and jsonb_array_length(public.admin_supplier_requests(null)) >= 2, 'Page Admin : demandes et alertes lisibles');
  perform public.admin_resolve_alert((select id from public.admin_alerts where status = 'open' limit 1));
  perform tests.as_system();
  -- La commande n'est jamais bloquée par une défaillance des demandes
  perform tests.check((select status from public.orders where id = oid) is not null, 'La commande reste valide');
end $$;

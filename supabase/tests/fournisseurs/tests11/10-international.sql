-- EZIAL INTERNATIONAL — « Retrait GP » : invisible tant que désactivé, création avec la vraie create_order de production,
-- forfait en FCFA, carte obligatoire, aucune mission ni frais Dakar, lots, statuts groupés, notifications, rentabilité,
-- et non-régression des commandes locales dans la même transaction.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
delete from public.intl_pickup_points; update public.intl_cities set enabled = false; update public.intl_countries set enabled = false;
update public.international_settings set enabled = false;
update public.card_payment_settings set enabled = false, api_ready = false, api_environment = null, api_checked_at = null;
update public.products set category = 'vetements', subcategory = 'femme' where id = '00000000-0000-4000-8000-0000000000e1';
update public.products set category = 'sacs', subcategory = 'sacs-a-main' where id = '00000000-0000-4000-8000-0000000000e2';
update public.products set category = 'beaute', subcategory = 'maquillage' where id = '00000000-0000-4000-8000-0000000000e4';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  other uuid := '00000000-0000-4000-8000-0000000000c2';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  e2 uuid := '00000000-0000-4000-8000-0000000000e2'; f2 uuid := '00000000-0000-4000-8000-0000000000f2';
  e4 uuid := '00000000-0000-4000-8000-0000000000e4'; f5 uuid := '00000000-0000-4000-8000-0000000000f5';
  paris uuid; lyon uuid; pt uuid; pt2 uuid; ov jsonb; r jsonb; o public.orders; s public.international_shipments; e text; oid uuid; oid2 uuid; oid3 uuid; local uuid;
  b jsonb; batch uuid; n int; stock_before int; fin jsonb; base jsonb;
begin
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612345678',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1), jsonb_build_object('productId', e2, 'variantId', f2, 'quantity', 1)));
  select id into paris from public.intl_cities where name = 'Paris';
  select id into lyon from public.intl_cities where name = 'Lyon';

  -- 1. Désactivé : invisible
  perform tests.check((select fee_xof from public.intl_countries where code = 'FR') = 9839, 'Forfait France : 15 € = 9 839 FCFA (parité fixe 655,957)');
  perform tests.check((public.international_public_info()->>'enabled')::boolean = false, 'Offre désactivée : page publique sans contenu');
  perform tests.as_user(cust);
  perform tests.check((public.international_offer()->>'available')::boolean = false, 'Offre désactivée : rien au checkout');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', paris)));
  perform tests.check(e like '%etrait GP n''est pas disponible%', 'Offre désactivée : commande Retrait GP refusée');
  e := tests.err('select public.admin_intl_overview()');
  perform tests.check(e like '%Accès refusé%', 'Un client ne lit pas l''administration internationale');
  perform tests.as_system();

  -- 2. Admin : destinations, point de retrait ; activation refusée sans carte en production
  perform tests.as_user(admin);
  perform public.admin_intl_save('country', jsonb_build_object('code', 'FR', 'name', 'France', 'enabled', true, 'feeEur', 15, 'minDays', 3, 'maxDays', 7, 'partnerName', 'Yóbbal GP (partenariat à confirmer)'));
  perform public.admin_intl_save('city', jsonb_build_object('id', paris, 'enabled', true));
  perform public.admin_intl_save('city', jsonb_build_object('id', lyon, 'enabled', true));
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Point Paris (test)', 'address', 'Adresse fictive de test', 'enabled', true))->>'id')::uuid;
  pt2 := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Second point Paris (test)', 'enabled', true))->>'id')::uuid;
  perform public.admin_intl_save('point', jsonb_build_object('cityId', lyon, 'name', 'Point Lyon non confirmé', 'enabled', false));
  ov := public.admin_intl_overview();
  perform tests.check(jsonb_array_length(ov->'countries'->0->'cities') = 8 and (ov->>'cardLive')::boolean = false, 'Admin : 8 villes françaises listées ; carte pas encore en production');
  e := tests.err('select public.admin_intl_save(''settings'', ''{"enabled": true}''::jsonb)');
  perform tests.check(e like '%paiement par carte%', 'Activation refusée tant que la carte n''est pas active en production');
  perform tests.as_system();

  -- 3. Compte testeur + carte de test : offre visible ; seules les villes avec un point actif sont proposées
  perform public.card_payments_record_api_status(true, true, 'test', false, null);
  insert into public.payment_testers (user_id) values (cust) on conflict do nothing;
  perform tests.as_user(cust);
  ov := public.international_offer();
  perform tests.check((ov->>'available')::boolean and jsonb_array_length(ov->'countries') = 1 and jsonb_array_length(ov->'countries'->0->'cities') = 1
    and ov->'countries'->0->'cities'->0->>'name' = 'Paris' and jsonb_array_length(ov->'countries'->0->'cities'->0->'pickupPoints') = 2,
    'Offre testeur : Paris seule (Lyon sans point actif), deux points de retrait au choix');
  perform tests.check((public.international_cart_check(array[e1, e2, e4])->>e4::text)::boolean = false and (public.international_cart_check(array[e1, e2, e4])->>e1::text)::boolean,
    'Panier : maquillage non expédiable, vêtement expédiable');
  perform tests.as_user(other);
  perform tests.check((public.international_offer()->>'available')::boolean = false, 'Client non testeur : offre toujours invisible');

  -- 4. Refus : article non éligible, ville sans point, téléphone, point d'une autre ville
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_international_order(%L::jsonb)', jsonb_set(base, '{items}', base->'items' || jsonb_build_array(jsonb_build_object('productId', e4, 'variantId', f5, 'quantity', 1)))
       || jsonb_build_object('cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612345678')));
  perform tests.check(e like '%Non expédiable%Pantalon%', 'Article non éligible : refusé avec son nom');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', lyon, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612345678')));
  perform tests.check(e like '%point de retrait%', 'Point de retrait d''une autre ville : refusé');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '0612345678')));
  perform tests.check(e like '%indicatif international%', 'Téléphone sans indicatif international : refusé');

  -- 5. Commande Retrait GP : forfait, carte, aucune coordonnée ni frais Dakar, stock réservé
  select stock into stock_before from public.product_variants where id = f1;
  r := public.create_international_order(base || jsonb_build_object('cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612345678',
         'paymentMethod', 'wave', 'latitude', 14.7, 'longitude', -17.4, 'urgentDelivery', true, 'buyerResidence', jsonb_build_object('country', 'France', 'city', 'Lille')));
  oid := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  select * into o from public.orders where id = oid;
  select * into s from public.international_shipments where order_id = oid;
  perform tests.check(o.payment_method = 'card' and o.payment_required and o.delivery_latitude is null and coalesce(o.urgent_fee, 0) = 0 and o.delivery_fee = 9839
    and o.total_amount = o.products_subtotal - o.discount_amount + 9839, 'Commande Retrait GP : carte imposée, forfait 9 839 FCFA, ni coordonnées Dakar ni urgence');
  perform tests.check(s.status = 'collecting' and s.fee_eur = 15 and s.min_days = 3 and s.max_days = 7 and s.buyer_city = 'Lille' and s.pickup_point_id = pt,
    'Expédition enregistrée : destination, point, délai 3 à 7 jours, ville de résidence (Lille) sans incidence');
  perform tests.check((select bool_and(fulfillment_type = 'delivery' and status = 'preparing') from public.order_shops where order_id = oid) and (select count(*) from public.order_shops where order_id = oid) = 2,
    'Deux boutiques préparent comme d''habitude');
  perform tests.check((select stock from public.product_variants where id = f1) = stock_before - 1, 'Stock réservé (règle existante)');
  perform tests.check(not exists (select 1 from public.order_logistics where order_id = oid), 'Aucun calcul de trajet Dakar');

  -- 6. Non-régression locale dans la même transaction : le drapeau ne fuit pas
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', tests.cart(false) - 'latitude' - 'longitude' || jsonb_build_object('paymentMethod', 'wave')));
  perform tests.check(e like '%Coordonnées de livraison manquantes%', 'Commande locale : coordonnées toujours exigées');
  local := (public.create_order(tests.cart(false) || jsonb_build_object('paymentMethod', 'wave'))->'order'->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select delivery_fee > 0 and delivery_latitude is not null from public.orders where id = local)
    and not exists (select 1 from public.international_shipments where order_id = local), 'Commande locale : frais de livraison calculés, aucune expédition internationale');

  -- 7. Paiement puis boutiques prêtes : aucune mission livreur, parts vendeurs versables (règle existante)
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'card', 'confirmed', o.total_amount, 'pt-intl-' || oid);
  update public.orders set payment_status = 'paid' where id = oid;
  update public.order_shops set status = 'ready' where order_id = oid;
  perform tests.check(not exists (select 1 from public.delivery_missions where order_id = oid), 'Boutiques prêtes : aucune mission de livreur pour le Retrait GP');
  update public.payment_transactions set status = 'confirmed' where order_id = local and false;
  update public.orders set payment_status = 'paid' where id = local;
  update public.order_shops set status = 'ready' where order_id = local;
  perform tests.check(exists (select 1 from public.delivery_missions where order_id = local), 'Commande locale prête : mission de livreur créée (inchangé)');

  -- 8. Deux autres commandes : une à Paris non prête, une prête
  perform tests.as_user(cust);
  oid2 := (public.create_international_order(base || jsonb_build_object('cityId', paris, 'pickupPointId', pt2, 'recipientName', 'Moussa Diop', 'recipientPhone', '+33698765432'))->'order'->>'id')::uuid;
  oid3 := (public.create_international_order(base || jsonb_build_object('cityId', paris, 'pickupPointId', pt, 'recipientName', 'Fatou Sow', 'recipientPhone', '+221771112233'))->'order'->>'id')::uuid;
  perform tests.as_system();
  update public.orders set payment_status = 'paid' where id in (oid2, oid3);
  update public.order_shops set status = 'ready' where order_id = oid3;

  -- 9. Admin : commandes prêtes repérées, lot, statut groupé, notifications
  perform tests.as_user(admin);
  ov := public.admin_intl_orders(false);
  perform tests.check((select count(*) from jsonb_array_elements(ov) x where (x->>'readyToShip')::boolean) = 2
    and (select (x->>'readyToShip')::boolean from jsonb_array_elements(ov) x where x->>'orderId' = oid2::text) = false, 'Admin : 2 commandes prêtes à expédier repérées automatiquement, 1 en préparation');
  e := tests.err(format('select public.admin_intl_batch_create(array[%L, %L]::uuid[])', oid, oid2));
  perform tests.check(e like '%non prêtes%', 'Lot refusé avec une commande dont les boutiques ne sont pas prêtes');
  b := public.admin_intl_batch_create(array[oid, oid3]);
  batch := (b->>'id')::uuid;
  perform tests.check(b->>'reference' like 'LOT-%' and (select count(*) from public.international_shipments where batch_id = batch) = 2, 'Lot créé pour Paris avec 2 commandes (chacune reste identifiable)');
  perform public.admin_intl_update(array[oid, oid3], jsonb_build_object('weightGrams', 1800));
  perform public.admin_intl_batch_update(batch, jsonb_build_object('departureDate', current_date, 'carrierReference', 'GP-TEST-1', 'transportCostXof', 9000, 'handlingCostXof', 2000));
  perform tests.as_system(); delete from public.notifications; perform tests.as_user(admin);
  perform public.admin_intl_batch_update(batch, jsonb_build_object('status', 'handed_over'));
  perform tests.as_system();
  perform tests.check((select bool_and(status = 'handed_over') from public.international_shipments where batch_id = batch)
    and (select count(*) from public.notifications where type = 'international_shipment') = 2, 'Lot remis au partenaire : 2 colis mis à jour, 2 clients notifiés en une action');
  perform tests.as_user(admin);
  perform public.admin_intl_batch_update(batch, jsonb_build_object('status', 'available'));
  perform tests.as_system();
  perform tests.check((select count(*) from public.notifications where type = 'international_shipment' and body like '%Point Paris (test)%') = 2, 'Disponible au point de retrait : notification avec le point de retrait');
  perform tests.as_user(admin);
  perform public.admin_intl_update(array[oid], jsonb_build_object('status', 'picked_up'));
  perform tests.as_system();
  perform tests.check((select status from public.orders where id = oid) = 'picked_up' and (select status from public.international_shipments where order_id = oid) = 'picked_up',
    'Récupérée : commande clôturée côté client');
  perform tests.as_user(admin);
  perform public.admin_intl_update(array[oid3], jsonb_build_object('incident', 'unclaimed'));
  perform tests.as_system();
  perform tests.check((select incident from public.international_shipments where order_id = oid3) = 'unclaimed'
    and exists (select 1 from public.notifications where order_id = oid3 and title like '%attend toujours%'), 'Colis non récupéré : incident et rappel au client');
  perform tests.as_user(admin);
  perform public.admin_intl_update(array[oid3], jsonb_build_object('incident', null));
  perform tests.check((select incident from public.international_shipments where order_id = oid3) is null, 'Incident levé');
  e := tests.err(format('select public.admin_intl_update(array[%L]::uuid[], ''{"status": "handed_over"}''::jsonb)', oid2));
  perform tests.check(e like '%pas prêtes%', 'Statut d''expédition refusé si les boutiques ne sont pas prêtes');

  -- 10. Rentabilité
  fin := (select x from jsonb_array_elements(public.admin_intl_batches()) x where x->>'id' = batch::text);
  perform tests.check((fin->>'revenueXof')::int = 2 * 9839 and (fin->>'marginXof')::int = 2 * 9839 - 11000 and (fin->>'weightGrams')::int = 3600,
    'Lot : recettes 19 678 FCFA, coûts 11 000 FCFA, marge 8 678 FCFA, poids 3,6 kg');
  fin := public.admin_intl_finance(now() - interval '1 day', now() + interval '1 day');
  perform tests.check((fin->>'orders')::int = 3 and (fin->>'shippingRevenueXof')::int = 3 * 9839 and (fin->>'transportCostXof')::int = 9000, 'Rentabilité de la période : forfaits encaissés et coûts réels');

  -- 11. Suivi client : sa commande seulement, sans lot ni coût
  perform tests.as_user(cust);
  ov := public.my_international_shipment(oid);
  perform tests.check(ov->>'status' = 'picked_up' and ov->'pickupPoint'->>'name' = 'Point Paris (test)' and not ov ? 'batchId' and not ov ? 'transportCostXof'
    and jsonb_array_length(ov->'history') >= 3, 'Suivi client : statut, point de retrait et historique, sans données internes');
  perform tests.as_user(other);
  perform tests.check(public.my_international_shipment(oid) is null, 'Un autre client ne voit pas l''expédition');
  e := tests.err(format('select public.admin_intl_batch_create(array[%L]::uuid[])', oid2));
  perform tests.check(e like '%Accès refusé%', 'Un client ne crée pas de lot');
  perform tests.as_system();
end $$;

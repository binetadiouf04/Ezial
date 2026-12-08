-- Itinéraire optimisé et prix unique (docs/sql/livraison-itineraire-optimise.sql)
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; other uuid := '00000000-0000-4000-8000-0000000000c2';
  drv uuid := '00000000-0000-4000-8000-0000000000aa';
  b1 uuid := '00000000-0000-4000-8000-0000000000b1'; b2 uuid := '00000000-0000-4000-8000-0000000000b2';
  p1 uuid := '00000000-0000-4000-8000-0000000000e9'; v1 uuid := '00000000-0000-4000-8000-0000000000f9';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  q uuid; q2 uuid; r jsonb; oid uuid; mid uuid; e text; j jsonb; base jsonb; v_stops jsonb; pts jsonb;
begin
  -- Barème (seuils, exemples de la demande, jamais de tarif sur 0 km)
  perform tests.check(ezial_private.delivery_fee_for_meters(1200) = 500 and ezial_private.delivery_fee_for_meters(1201) = 800
    and ezial_private.delivery_fee_for_meters(2500) = 800 and ezial_private.delivery_fee_for_meters(2504) = 801, 'Barème : seuils 1,2 km et 2,5 km, arrondi final');
  perform tests.check(ezial_private.delivery_fee_for_meters(4000) = 1025 and ezial_private.delivery_fee_for_meters(10000) = 1925, 'Barème : 4 km = 1 025 FCFA, 10 km = 1 925 FCFA');
  perform tests.check(ezial_private.delivery_fee_for_meters(0) is null and ezial_private.delivery_fee_for_meters(null) is null, 'Barème : aucun tarif sur 0 km');
  perform tests.check(public.calculate_delivery_fee(4) = 1025, 'calculate_delivery_fee applique le même barème');

  -- Siège : Boutique Un (officielle) au siège, Boutique Deux ailleurs
  update public.delivery_hub_settings set latitude = 14.74282, longitude = -17.46635, hub_required = true;
  update public.shops set latitude = 14.74282, longitude = -17.46635 where id = b1;
  update public.shops set latitude = 14.70000, longitude = -17.45000 where id = b2;
  pts := jsonb_build_array(jsonb_build_object('lat', 14.70000, 'lng', -17.45000), jsonb_build_object('lat', 14.74282, 'lng', -17.46635));
  v_stops := jsonb_build_array(
    jsonb_build_object('seq', 1, 'kind', 'pickup', 'shopIds', jsonb_build_array(b2), 'supplierIds', '[]'::jsonb, 'legMeters', 0, 'names', jsonb_build_array('Boutique Deux')),
    jsonb_build_object('seq', 2, 'kind', 'hub', 'shopIds', jsonb_build_array(b1), 'supplierIds', '[]'::jsonb, 'legMeters', 5600, 'names', jsonb_build_array('Boutique Un')),
    jsonb_build_object('seq', 3, 'kind', 'client', 'shopIds', '[]'::jsonb, 'supplierIds', '[]'::jsonb, 'legMeters', 400, 'names', '[]'::jsonb));
  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (cust, 14.69, -17.44, pts, true, v_stops, 6000, 1325) returning id into q;
  base := jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave',
    'items', jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1), jsonb_build_object('productId',p1,'variantId',v1,'quantity',1)));

  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', base));
  perform tests.check(e like '%reste à confirmer%', 'Sans devis : commande refusée, « le prix de livraison reste à confirmer »');
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q, 'latitude', 14.6950)));
  perform tests.check(e like '%adresse de livraison a changé%', 'Adresse différente du devis : refusée');
  e := tests.err(format('select public.create_order(%L::jsonb)', (base - 'items') || jsonb_build_object('deliveryQuoteId', q,
        'items', jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1)))));
  perform tests.check(e like '%panier a changé%', 'Panier différent du devis (moins d''adresses) : refusé');
  perform tests.as_user(other);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q)));
  perform tests.check(e like '%expiré ou reste à confirmer%', 'Devis d''un autre client : refusé');

  -- Commande valide : prix du devis, itinéraire enregistré, ordre des boutiques = itinéraire
  perform tests.as_user(cust);
  r := public.create_order(base || jsonb_build_object('deliveryQuoteId', q));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select delivery_fee from public.orders where id = oid) = 1325, 'Prix enregistré = prix du devis (6 km → 1 325 FCFA), une seule fois');
  perform tests.check((select total_meters = 6000 and uses_hub and jsonb_array_length(stops) = 3 from public.order_delivery_routes where order_id = oid), 'Arrêts, distances et total enregistrés avec la commande');
  perform tests.check((select (stops->1->>'legMeters')::int = 5600 and stops->1->>'kind' = 'hub' from public.order_delivery_routes where order_id = oid), 'Passage au siège enregistré avec sa distance d''étape');
  perform tests.check((select route_sequence from public.order_shops where order_id = oid and shop_id = b2) = 1
    and (select route_sequence from public.order_shops where order_id = oid and shop_id = b1) = 2, 'Ordre des boutiques = itinéraire retenu (pas l''ordre du panier)');
  perform tests.check((select consumed_at is not null and order_id = oid from public.delivery_route_quotes where id = q), 'Devis consommé');
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q)));
  perform tests.check(e like '%expiré ou reste à confirmer%', 'Un devis ne sert qu''une fois');

  -- Devis incohérent (prix ≠ barème) ou expiré : refusé
  perform tests.as_system();
  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (cust, 14.69, -17.44, pts, true, v_stops, 6000, 800) returning id into q2;
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q2)));
  perform tests.check(e like '%reste à confirmer%', 'Prix du devis différent du barème : refusé');
  perform tests.as_system();
  update public.delivery_route_quotes set fee_fcfa = 1325, expires_at = now() - interval '1 minute' where id = q2;
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q2)));
  perform tests.check(e like '%expiré%', 'Devis expiré : refusé');

  -- Application livreur : arrêts numérotés, reprise après collecte
  perform tests.as_system();
  update public.order_shops set status = 'ready' where order_id = oid;
  perform ezial_private.ensure_delivery_mission(oid);
  select id into mid from public.delivery_missions where order_id = oid;
  update public.delivery_missions set driver_id = drv, status = 'picking_up' where id = mid;
  perform tests.check((select array_agg(shop_id order by stop_order) from public.delivery_stops where mission_id = mid) = array[b2, b1], 'Mission : arrêts dans l''ordre de l''itinéraire');
  perform tests.as_user(drv);
  j := public.driver_mission_route(mid);
  perform tests.check(jsonb_array_length(j->'stops') = 3 and (j->>'usesHub')::boolean and j->'hub'->>'name' = 'Siège Ezial', 'Livreur : 3 arrêts numérotés avec le siège');
  perform tests.check(not (j->'stops'->0->>'done')::boolean and (j->'stops'->0->>'ready')::boolean, 'Livreur : première collecte à faire, prête');
  perform tests.as_system();
  update public.delivery_stops set status = 'picked_up' where mission_id = mid and shop_id = b2;
  perform tests.as_user(drv);
  j := public.driver_mission_route(mid);
  perform tests.check((j->'stops'->0->>'done')::boolean and not (j->'stops'->1->>'done')::boolean, 'Reprise : collecte faite marquée, la suivante reste à faire');
  perform tests.as_system(); perform tests.check((select delivery_fee from public.orders where id = oid) = 1325, 'Reprise : aucun nouveau prix pour la cliente'); perform tests.as_user(drv);
  perform tests.as_user(other);
  e := tests.err(format('select public.driver_mission_route(%L)', mid));
  perform tests.check(e like '%Accès refusé%', 'Parcours : refusé à un autre compte');
  perform tests.as_system();

  -- Commande à une seule boutique : boutique → client, sans siège
  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (cust, 14.69, -17.44, jsonb_build_array(jsonb_build_object('lat', 14.70000, 'lng', -17.45000)), false,
    jsonb_build_array(jsonb_build_object('seq', 1, 'kind', 'pickup', 'shopIds', jsonb_build_array(b2), 'supplierIds', '[]'::jsonb, 'legMeters', 0),
                      jsonb_build_object('seq', 2, 'kind', 'client', 'shopIds', '[]'::jsonb, 'supplierIds', '[]'::jsonb, 'legMeters', 1200)), 1200, 500) returning id into q2;
  perform tests.as_user(cust);
  r := public.create_order((base - 'items') || jsonb_build_object('deliveryQuoteId', q2, 'items', jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system();
  perform tests.check((r->'order'->>'delivery_fee')::numeric = 500 and not (select uses_hub from public.order_delivery_routes where order_id = (r->'order'->>'id')::uuid), 'Une seule boutique : 1,2 km → 500 FCFA, sans passage au siège');
end $$;

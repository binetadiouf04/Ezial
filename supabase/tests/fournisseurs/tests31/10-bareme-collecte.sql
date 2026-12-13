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
  -- Nouveau barème (13 déc. 2026)
  perform tests.check(ezial_private.delivery_fee_for_meters(1200) = 500 and ezial_private.delivery_fee_for_meters(1201) = 800
    and ezial_private.delivery_fee_for_meters(2000) = 800 and ezial_private.delivery_fee_for_meters(2005) = 801, 'Barème 2026-12 : 500 jusqu''à 1,2 km, 800 jusqu''à 2 km');
  perform tests.check(ezial_private.delivery_fee_for_meters(3000) = 900 and ezial_private.delivery_fee_for_meters(4000) = 1000 and ezial_private.delivery_fee_for_meters(10000) = 1600, 'Barème 2026-12 : +100 FCFA par km au-delà de 2 km');
  perform tests.check(public.calculate_delivery_fee(4) = 1000, 'calculate_delivery_fee applique le nouveau barème');
  perform tests.check(ezial_private.multi_shop_collection_fee(1) = 0 and ezial_private.multi_shop_collection_fee(2) = 300 and ezial_private.multi_shop_collection_fee(3) = 300, 'Collecte : 300 FCFA dès 2 boutiques, rien pour une seule');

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
  values (cust, 14.69, -17.44, pts, true, v_stops, 6000, 1200) returning id into q;
  base := jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money',
    'items', jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1), jsonb_build_object('productId',p1,'variantId',v1,'quantity',1)));

  perform tests.check(ezial_private.quote_shop_count(v_stops) = 2, 'Devis : 2 boutiques collectées');
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q)));
  perform tests.check(e like '%reste à confirmer%', 'Devis multi-boutiques sans les 300 FCFA de collecte : refusé');
  perform tests.as_system();
  update public.delivery_route_quotes set fee_fcfa = 1500 where id = q;
  perform tests.as_user(cust);
  r := public.create_order(base || jsonb_build_object('deliveryQuoteId', q));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select delivery_fee from public.orders where id = oid) = 1500, 'Multi-boutiques : 6 km = 1 200 FCFA + 300 FCFA de collecte = 1 500 FCFA');
end $$;

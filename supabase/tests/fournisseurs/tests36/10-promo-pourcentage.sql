-- Codes en pourcentage : seulement les lignes à prix normal ; articles déjà remisés gardent leur prix promo ;
-- codes à montant fixe (EZI2500) inchangés (docs/sql/promo-pourcentage-prix-normal.sql).
-- Mêmes cas que src/shared/promoPercent.test.mjs (remise affichée par le site = remise du serveur).
select tests.reset();
delete from public.promotion_redemptions; delete from public.promotion_targets; delete from public.promotion_seller_shares;
delete from public.promotions where code in ('PCT10', 'EZI2500', 'PCTMIN', 'PCT50MAX');
update public.promotions set status = 'paused' where status = 'active' and code is null;
insert into public.promotions (name, code, kind, value, min_amount, max_discount, starts_at, ends_at, status, max_uses_per_customer) values
  ('Test 10 %', 'PCT10', 'percent', 10, 0, null, now() - interval '1 day', now() + interval '30 days', 'active', null),
  ('Test fixe', 'EZI2500', 'fixed', 2500, 0, null, now() - interval '1 day', now() + interval '30 days', 'active', null),
  ('Test minimum', 'PCTMIN', 'percent', 10, 30000, null, now() - interval '1 day', now() + interval '30 days', 'active', null),
  ('Test plafond', 'PCT50MAX', 'percent', 50, 0, 3000, now() - interval '1 day', now() + interval '30 days', 'active', null);
-- Parfum (e9, 5 000, Boutique Un) en promotion à 4 000 ; Sac (e2, 20 000, Boutique Deux) à prix normal.
update public.products set is_promo = true, promo_price = 4000, promo_start = now() - interval '1 day', promo_end = now() + interval '30 days' where id = '00000000-0000-4000-8000-0000000000e9';
update public.products set is_promo = false, promo_price = null where id = '00000000-0000-4000-8000-0000000000e2';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1';
  b1 uuid := '00000000-0000-4000-8000-0000000000b1'; b2 uuid := '00000000-0000-4000-8000-0000000000b2';
  p1 uuid := '00000000-0000-4000-8000-0000000000e9'; v1 uuid := '00000000-0000-4000-8000-0000000000f9';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  both_items jsonb; promo_only jsonb; r jsonb; e text; q uuid; base jsonb; oid uuid; pts jsonb; v_stops jsonb;
begin
  both_items := jsonb_build_array(jsonb_build_object('productId', p2, 'variantId', v2, 'quantity', 1), jsonb_build_object('productId', p1, 'variantId', v1, 'quantity', 1));
  promo_only := jsonb_build_array(jsonb_build_object('productId', p1, 'variantId', v1, 'quantity', 2));

  -- Aperçu du panier (promotions_preview)
  perform tests.as_user(cust);
  r := public.promotions_preview(jsonb_build_object('items', both_items, 'promoCode', 'PCT10'));
  perform tests.check((r->>'valid')::boolean and (r->'applied'->>'productDiscount')::int = 2000 and (r->'applied'->>'eligibleAmount')::int = 20000,
    'Aperçu : 10 % sur le seul article à prix normal (20 000 → 2 000), l''article remisé garde son prix promo');
  r := public.promotions_preview(jsonb_build_object('items', promo_only, 'promoCode', 'PCT10'));
  perform tests.check(not (r->>'valid')::boolean and r->>'message' = 'Ce code ne s''applique pas aux articles déjà en promotion.',
    'Aperçu : tous les articles déjà en promotion → explication claire');
  r := public.promotions_preview(jsonb_build_object('items', promo_only, 'promoCode', 'EZI2500'));
  perform tests.check((r->>'valid')::boolean and (r->'applied'->>'productDiscount')::int = 2500, 'Aperçu : code fixe EZI2500 inchangé, même sur des articles remisés');
  r := public.promotions_preview(jsonb_build_object('items', both_items, 'promoCode', 'PCTMIN'));
  perform tests.check(not (r->>'valid')::boolean and r->>'message' like 'Il manque 6 000 FCFA%', 'Aperçu : minimum inchangé (tous les articles visés : 24 000 < 30 000)');
  r := public.promotions_preview(jsonb_build_object('items', both_items, 'promoCode', 'PCT50MAX'));
  perform tests.check((r->>'valid')::boolean and (r->'applied'->>'productDiscount')::int = 3000, 'Aperçu : plafond respecté (50 % de 20 000 plafonné à 3 000)');
  perform tests.as_system();
  update public.products set is_promo = false where id = p1;
  perform tests.as_user(cust);
  r := public.promotions_preview(jsonb_build_object('items', both_items, 'promoCode', 'PCT10'));
  perform tests.check((r->'applied'->>'productDiscount')::int = 2500, 'Aperçu : sans promotion produit, 10 % sur tout le panier (25 000 → 2 500)');
  perform tests.as_system();
  update public.products set is_promo = true where id = p1;

  -- Commande (create_order) : même règle, appliquée par le serveur
  update public.delivery_hub_settings set latitude = 14.74282, longitude = -17.46635, hub_required = true;
  update public.shops set latitude = 14.74282, longitude = -17.46635 where id = b1;
  update public.shops set latitude = 14.70000, longitude = -17.45000 where id = b2;
  pts := jsonb_build_array(jsonb_build_object('lat', 14.70000, 'lng', -17.45000), jsonb_build_object('lat', 14.74282, 'lng', -17.46635));
  v_stops := jsonb_build_array(
    jsonb_build_object('seq', 1, 'kind', 'pickup', 'shopIds', jsonb_build_array(b2), 'supplierIds', '[]'::jsonb, 'legMeters', 0, 'names', jsonb_build_array('Boutique Deux')),
    jsonb_build_object('seq', 2, 'kind', 'hub', 'shopIds', jsonb_build_array(b1), 'supplierIds', '[]'::jsonb, 'legMeters', 5600, 'names', jsonb_build_array('Boutique Un')),
    jsonb_build_object('seq', 3, 'kind', 'client', 'shopIds', '[]'::jsonb, 'supplierIds', '[]'::jsonb, 'legMeters', 400, 'names', '[]'::jsonb));
  base := jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money');

  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (cust, 14.69, -17.44, pts, true, v_stops, 6000, 1200) returning id into q;
  perform tests.as_user(cust);
  r := public.create_order(base || jsonb_build_object('deliveryQuoteId', q, 'items', both_items, 'promoCode', 'PCT10'));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select promo_discount = 2000 and promo_code = 'PCT10' and total_amount = 4000 + 20000 - 2000 + 1200 from public.orders where id = oid),
    'Commande : 10 % sur l''article à prix normal seulement (remise 2 000, total 23 200)');
  perform tests.check((select unit_price = 4000 and original_unit_price = 5000 from public.order_items where order_id = oid and product_id = p1),
    'Commande : l''article remisé garde son prix promo (4 000)');
  perform tests.check((select coalesce(promo_allocation, 0) = 0 from public.order_shops where order_id = oid and shop_id = b1)
    and (select promo_allocation = 2000 from public.order_shops where order_id = oid and shop_id = b2), 'Commande : remise rattachée à la boutique de l''article à prix normal');
  perform tests.check((select eligible_amount = 20000 and product_discount = 2000 from public.promotion_redemptions where order_id = oid), 'Commande : utilisation enregistrée (base 20 000)');

  -- Tous les articles déjà en promotion : refus clair, rien n'est créé.
  update public.products set is_promo = true, promo_price = 18000, promo_start = null, promo_end = null where id = p2;
  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (cust, 14.69, -17.44, pts, true, v_stops, 6000, 1200) returning id into q;
  perform tests.as_user(cust);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('deliveryQuoteId', q, 'items', both_items, 'promoCode', 'PCT10')));
  perform tests.check(e like '%Ce code ne s''applique pas aux articles déjà en promotion.%', 'Commande : code % refusé si tous les articles sont déjà en promotion');
  perform tests.as_system();
  perform tests.check((select count(*) from public.orders) = 1, 'Commande refusée : rien n''est créé');

  -- Code fixe : inchangé (s'applique aussi aux articles remisés).
  perform tests.as_user(cust);
  r := public.create_order(base || jsonb_build_object('deliveryQuoteId', q, 'items', both_items, 'promoCode', 'EZI2500'));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select promo_discount = 2500 and promo_code = 'EZI2500' and total_amount = 4000 + 18000 - 2500 + 1200 from public.orders where id = oid),
    'Commande : code fixe EZI2500 inchangé (2 500, articles remisés compris)');
end $$;
select tests.reset();
delete from public.promotion_redemptions;
delete from public.promotions where code in ('PCT10', 'EZI2500', 'PCTMIN', 'PCT50MAX');
update public.products set is_promo = false, promo_price = null, promo_start = null, promo_end = null
 where id in ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-4000-8000-0000000000e2');

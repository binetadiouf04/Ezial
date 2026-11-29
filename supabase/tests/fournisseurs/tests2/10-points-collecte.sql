-- PHASE 2 : points de collecte réels et frais de livraison (grille inchangée : 100 FCFA/km, 800 à 4 000)
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; own uuid := '00000000-0000-4000-8000-0000000000d1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p2 uuid := '00000000-0000-4000-8000-0000000000e2'; p3 uuid := '00000000-0000-4000-8000-0000000000e3'; p4 uuid := '00000000-0000-4000-8000-0000000000e4';
  v1 uuid := '00000000-0000-4000-8000-0000000000f1'; v2 uuid := '00000000-0000-4000-8000-0000000000f2'; v3 uuid := '00000000-0000-4000-8000-0000000000f3'; v5 uuid := '00000000-0000-4000-8000-0000000000f5';
  sa uuid; sb uuid; r jsonb; oid uuid; fee_stock integer; fee_sup integer; d_expected numeric; n integer; e text; pts record;
  shop_lat numeric := 14.70; shop_lng numeric := -17.45; cl_lat numeric := 14.69; cl_lng numeric := -17.44; ordr jsonb;
begin
  select id into sa from public.suppliers where lower(name) = 'dg fashion'; select id into sb from public.suppliers where lower(name) = 'diwaanu wakana';
  perform set_config('ezial.supplier_link', 'on', true);
  update public.product_suppliers set supplier_id = sa, supplier = 'Dg Fashion' where product_id in (p1, p3);
  update public.product_suppliers set supplier_id = sb, supplier = 'Diwaanu wakana' where product_id = p4;
  perform set_config('ezial.supplier_link', 'off', true);
  update public.shops set latitude = shop_lat, longitude = shop_lng where id in ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b2');
  -- Fournisseurs géolocalisés à des distances différentes ; Dg Fashion : p1 (robe) et p3 (chemise) ; Diwaanu : p4 (pantalon)
  update public.suppliers set address_text = 'Marché HLM', latitude = 14.7167, longitude = -17.4500 where id = sa;      -- ~2 km au nord de la boutique
  update public.suppliers set address_text = 'Marché Sandaga', latitude = 14.6700, longitude = -17.4300 where id = sb;  -- plus au sud
  -- 0. Les fonctions de tarification de production sont bien chargées
  perform tests.check(public.calculate_delivery_fee(0.5) = 800 and public.calculate_delivery_fee(20) = 2000 and public.calculate_delivery_fee(100) = 4000, 'Grille de production : minimum 800, 100 FCFA/km, maximum 4 000');
  -- 1. Produit en stock Ezial (p2 d'une autre boutique, sans fournisseur) : point = boutique
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid; fee_stock := (r->'order'->>'delivery_fee')::int;
  d_expected := public.haversine_km(14.72, -17.47, cl_lat, cl_lng);
  perform tests.check(fee_stock = public.calculate_delivery_fee(d_expected), 'Stock / vendeur partenaire : frais calculés depuis la boutique, comme avant (' || fee_stock || ' FCFA)');
  perform tests.check((select collection_points from public.order_logistics where order_id = oid) = 1, 'Journal logistique : 1 point de collecte');
  -- 2. Produit d'un fournisseur (p4 Diwaanu, boutique officielle) : le point devient l'adresse du fournisseur
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p4,'variantId',v5,'quantity',2))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid; fee_sup := (r->'order'->>'delivery_fee')::int;
  d_expected := public.haversine_km(14.6700, -17.4300, cl_lat, cl_lng);
  perform tests.check(fee_sup = public.calculate_delivery_fee(d_expected), 'Fournisseur externe : frais calculés depuis l''adresse réelle du fournisseur, pas depuis la boutique (' || fee_sup || ' FCFA)');
  perform tests.check((select count(*) from ezial_private.order_collection_points(oid)) = 1 and (select source from ezial_private.order_collection_points(oid)) = 'supplier', 'Un seul point de collecte, de type fournisseur');
  -- 3. Plusieurs produits du même fournisseur : un seul point (p1 robe + p3 chemise = Dg Fashion)
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p1,'variantId',v1,'quantity',1), jsonb_build_object('productId',p3,'variantId',v3,'quantity',3))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select count(*) from ezial_private.order_collection_points(oid)) = 1 and ezial_private.order_collection_point_count(oid) = 1, 'Plusieurs produits du même fournisseur : un seul point de collecte');
  perform tests.check((r->'order'->>'delivery_fee')::int = public.calculate_delivery_fee(public.haversine_km(14.7167, -17.4500, cl_lat, cl_lng)), 'Même fournisseur : frais depuis son adresse (distance à vol d''oiseau)');
  -- 4. Deux fournisseurs : deux points, ordre par nom, distance = chaîne de points
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p4,'variantId',v5,'quantity',1), jsonb_build_object('productId',p3,'variantId',v3,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check(ezial_private.order_collection_point_count(oid) = 2, 'Deux fournisseurs : deux points de collecte');
  d_expected := public.haversine_km(14.7167, -17.4500, 14.6700, -17.4300) + public.haversine_km(14.6700, -17.4300, cl_lat, cl_lng);
  perform tests.check((r->'order'->>'delivery_fee')::int = public.calculate_delivery_fee(d_expected), 'Deux fournisseurs : distance = Dg Fashion → Diwaanu → client (ordre par nom)');
  perform tests.check((select name from ezial_private.order_collection_points(oid) order by seq limit 1) = 'Dg Fashion', 'Ordre des points : alphabétique par fournisseur');
  perform tests.check((select collection_extra_fee from public.order_logistics where order_id = oid) = 0 and (select customer_delivery_fee from public.order_logistics where order_id = oid) = (r->'order'->>'delivery_fee')::int, 'Frais supplémentaires de collecte à 0 : rien de plus facturé, frais du journal = frais de la commande');
  -- 5. Commande mixte : stock chez la boutique officielle (produit officiel sans fournisseur) + fournisseur : 2 points (boutique, fournisseur)
  insert into public.products (id, shop_id, name, reference, base_price) values ('00000000-0000-4000-8000-0000000000e9', '00000000-0000-4000-8000-0000000000b1', 'Stock Ezial', 'T-9', 5000) on conflict do nothing;
  insert into public.product_variants (id, product_id, stock) values ('00000000-0000-4000-8000-0000000000f9', '00000000-0000-4000-8000-0000000000e9', 10) on conflict do nothing;
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId','00000000-0000-4000-8000-0000000000e9','variantId','00000000-0000-4000-8000-0000000000f9','quantity',1), jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select array_agg(source order by seq) from ezial_private.order_collection_points(oid)) = array['shop','supplier'], 'Commande mixte (stock Ezial + fournisseur) : collecte au siège d''abord, puis chez le fournisseur');
  d_expected := public.haversine_km(shop_lat, shop_lng, 14.6700, -17.4300) + public.haversine_km(14.6700, -17.4300, cl_lat, cl_lng);
  perform tests.check((r->'order'->>'delivery_fee')::int = public.calculate_delivery_fee(d_expected), 'Commande mixte : distance boutique → fournisseur → client');
  -- 6. Commande combinant Ezial Boutique (fournisseur) et un vendeur partenaire : 2 boutiques, route dans l'ordre du panier
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p2,'variantId',v2,'quantity',1), jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select array_agg(source order by seq) from ezial_private.order_collection_points(oid)) = array['shop','supplier'], 'Ezial Boutique + vendeur partenaire : boutique du partenaire puis fournisseur d''Ezial, dans l''ordre du panier');
  -- 7. Fournisseur sans GPS : retombe sur la boutique (comportement d'avant), jamais d'erreur ni de coordonnée inventée
  update public.suppliers set latitude = null, longitude = null where id = sb;
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((select source from ezial_private.order_collection_points(oid)) = 'supplier_fallback' and (r->'order'->>'delivery_fee')::int = public.calculate_delivery_fee(public.haversine_km(shop_lat, shop_lng, cl_lat, cl_lng)), 'Fournisseur sans GPS : retombe sur l''adresse de la boutique (comportement d''avant)');
  update public.suppliers set latitude = 14.6700, longitude = -17.4300 where id = sb;
  -- 8. Retrait en boutique : aucun frais, aucun point de livraison
  perform tests.as_user(cust);
  update public.shops set pickup_enabled = true where id = '00000000-0000-4000-8000-0000000000b1'; perform tests.as_system();
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','paymentMethod','wave','shopFulfillments',jsonb_build_object('00000000-0000-4000-8000-0000000000b1', jsonb_build_object('type','pickup')),
    'items',jsonb_build_array(jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  perform tests.check((r->'order'->>'delivery_fee')::int = 0 and not exists (select 1 from public.order_logistics where order_id = oid), 'Retrait en boutique : aucun frais de livraison, pas de journal logistique');
  -- 9. Tarif figé : modifier le fournisseur après la commande ne change pas les frais enregistrés
  update public.suppliers set latitude = 14.80, longitude = -17.60 where id = sb;
  perform tests.check((select delivery_fee from public.orders where id = oid) = 0 and (select customer_delivery_fee from public.order_logistics order by created_at desc limit 1) is not null, 'Frais figés : les commandes existantes ne changent pas');
  update public.suppliers set latitude = 14.6700, longitude = -17.4300 where id = sb;
  -- 10. Frais de collecte supplémentaires configurables : appliqués seulement si activés
  update public.delivery_collection_settings set enabled = true, extra_collection_fee_fcfa = 300;
  perform tests.check(public.collection_extra_fee(1) = 0 and public.collection_extra_fee(2) = 300 and public.collection_extra_fee(3) = 600, 'Frais de collecte supplémentaires (si activés) : 300 FCFA par point au-delà du premier');
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',cl_lat,'longitude',cl_lng,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p4,'variantId',v5,'quantity',1), jsonb_build_object('productId',p3,'variantId',v3,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  d_expected := public.haversine_km(14.7167, -17.4500, 14.6700, -17.4300) + public.haversine_km(14.6700, -17.4300, cl_lat, cl_lng);
  perform tests.check((r->'order'->>'delivery_fee')::int = public.calculate_delivery_fee(d_expected) + 300 and (select collection_extra_fee from public.order_logistics where order_id = oid) = 300, 'Frais supplémentaires activés : +300 FCFA pour 2 points, enregistrés séparément dans le journal');
  update public.delivery_collection_settings set enabled = false, extra_collection_fee_fcfa = 0;
  -- 11. Droits : réglages et journal réservés à l'administration ; adresses jamais visibles d'un client
  perform tests.as_user(cust); select count(*) into n from public.order_logistics; perform tests.as_system(); perform tests.check(n = 0, 'Droits : un client ne lit pas le journal logistique');
  perform tests.as_user(cust); select count(*) into n from public.delivery_collection_settings; perform tests.as_system(); perform tests.check(n = 0, 'Droits : un client ne lit pas les réglages de collecte');
  perform tests.as_user(cust); e := tests.err('select * from ezial_private.order_collection_points(null)'); perform tests.as_system(); perform tests.check(e like '%permission denied%' or e like '%schema%', 'Droits : les points de collecte ne sont pas appelables par un client (' || left(e, 60) || ')');
  perform tests.as_user(admin); select count(*) into n from public.order_logistics; perform tests.as_system(); perform tests.check(n > 0, 'Droits : l''administration lit le journal logistique (' || n || ' commandes)');
  perform tests.as_user(admin); update public.delivery_collection_settings set extra_collection_fee_fcfa = 100; perform tests.as_system();
  perform tests.check((select extra_collection_fee_fcfa from public.delivery_collection_settings) = 100, 'Droits : l''administration modifie les réglages'); update public.delivery_collection_settings set extra_collection_fee_fcfa = 0;
  perform tests.as_user(cust); e := tests.err('update public.delivery_collection_settings set enabled = true'); perform tests.as_system();
  perform tests.check(not (select enabled from public.delivery_collection_settings), 'Droits : un client ne modifie pas les réglages');
end $$;

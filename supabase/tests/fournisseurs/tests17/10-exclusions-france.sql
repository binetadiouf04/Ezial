-- International v7 : sacs et sneakers exclus des expéditions vers la France, uniquement dans leurs catégories.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
delete from public.intl_pickup_points where name like '%(test)%';
drop table if exists tests.products_avant_v7; create table tests.products_avant_v7 as select id, category, subcategory, descriptive_attributes from public.products;
drop table if exists tests.cities_avant_v7; create table tests.cities_avant_v7 as select * from public.intl_cities;
update public.intl_cities set enabled = false; update public.intl_countries set enabled = false; update public.intl_pickup_points set enabled = false;
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now();
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
-- e1 : sneakers (Baskets) ; e2 : sac à main ; e3 : sandales ; e4 : portefeuille
update public.products set category = 'chaussures', subcategory = 'homme', descriptive_attributes = '{"Type de chaussure": ["Baskets"]}' where id = '00000000-0000-4000-8000-0000000000e1';
update public.products set category = 'sacs', subcategory = 'sacs-a-main', descriptive_attributes = '{}' where id = '00000000-0000-4000-8000-0000000000e2';
update public.products set category = 'chaussures', subcategory = 'femme', descriptive_attributes = '{"Type de chaussure": ["Sandales"]}' where id = '00000000-0000-4000-8000-0000000000e3';
update public.products set category = 'sacs', subcategory = 'portefeuilles', descriptive_attributes = '{}' where id = '00000000-0000-4000-8000-0000000000e4';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; e2 uuid := '00000000-0000-4000-8000-0000000000e2';
  e3 uuid := '00000000-0000-4000-8000-0000000000e3'; e4 uuid := '00000000-0000-4000-8000-0000000000e4';
  f1 uuid := '00000000-0000-4000-8000-0000000000f1'; f3 uuid := '00000000-0000-4000-8000-0000000000f3';
  paris uuid; pt uuid; bad uuid[]; q jsonb; e text;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  -- 1. Règles
  perform tests.check(not ezial_private.intl_product_eligible_in(e1, 'FR') and not ezial_private.intl_product_eligible_in(e2, 'FR'), 'France : sneakers et sac à main exclus');
  perform tests.check(ezial_private.intl_product_eligible_in(e3, 'FR') and ezial_private.intl_product_eligible_in(e4, 'FR'), 'France : sandales et portefeuille gardent leurs règles');
  perform tests.check(ezial_private.intl_product_eligible_in(e1, 'CA') and ezial_private.intl_product_eligible_in(e2, 'CA'), 'Canada : sneakers et sacs toujours expédiables');
  perform tests.check(ezial_private.intl_product_eligible_in(e1, '*') and ezial_private.intl_product_eligible_in(e2, '*'), 'Règle générale inchangée');
  -- Exception Made in Sénégal (« Fait à la main ») : sneakers et sacs faits à la main restent expédiables vers la France
  update public.products set descriptive_attributes = '{"Type de chaussure": ["Baskets"], "Fait à la main": ["Oui"]}' where id = e1;
  update public.products set descriptive_attributes = '{"Fait à la main": ["Oui"]}' where id = e2;
  perform tests.check(ezial_private.intl_product_eligible_in(e1, 'FR') and ezial_private.intl_product_eligible_in(e2, 'FR'), 'France : sneakers et sac « Fait à la main » (Made in Sénégal) acceptés');
  update public.products set descriptive_attributes = '{"Type de chaussure": ["Baskets"], "Fait à la main": ["Non"]}' where id = e1;
  update public.products set descriptive_attributes = '{}' where id = e2;
  perform tests.check(not ezial_private.intl_product_eligible_in(e1, 'FR') and not ezial_private.intl_product_eligible_in(e2, 'FR'), 'France : sans « Fait à la main », toujours exclus');
  update public.products set descriptive_attributes = '{"Type de chaussure": ["Baskets"]}' where id = e1;
  -- 2. Vérification dès le choix du pays
  perform tests.as_user(null, 'anon');
  bad := public.international_country_check('fr', array[e1, e2, e3, e4]);
  perform tests.check(e1 = any(bad) and e2 = any(bad) and cardinality(bad) = 2, 'Choix de la France : les 2 articles exclus signalés, pas les autres');
  perform tests.check(cardinality(public.international_country_check('CA', array[e1, e2])) = 0, 'Choix du Canada : rien à signaler');
  perform tests.check(cardinality(public.international_country_check('x', array[e1])) = 0, 'Code pays invalide : rien');
  -- 3. Serveur : commande France refusée avec des sneakers, acceptée sans
  perform tests.as_user(admin);
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Point Paris (test)', 'address', 'Adresse de test', 'phone', '+33100000000', 'enabled', true))->>'id')::uuid;
  perform public.admin_intl_save('city', jsonb_build_object('id', paris, 'enabled', true, 'customerRatePerKg', 10, 'supplierRatePerKg', 10, 'minDays', 3, 'maxDays', 7));
  perform public.admin_intl_save('country', jsonb_build_object('code', 'FR', 'name', 'France', 'enabled', true, 'currency', 'EUR', 'minDays', 3, 'maxDays', 7));
  perform tests.as_user(cust);
  q := public.international_quote(paris, jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1), jsonb_build_object('productId', e3, 'variantId', f3, 'quantity', 1)));
  perform tests.check((q->'ineligibleProductIds') = to_jsonb(array[e1::text]), 'Devis Paris : sneakers signalées, sandales admises');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)), 'cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000')));
  perform tests.check(e like 'Non expédiable%', 'Serveur : commande France avec sneakers refusée');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e3, 'variantId', f3, 'quantity', 1)), 'cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000')));
  perform tests.check(e = 'aucune erreur', 'Serveur : commande France sans article exclu acceptée (' || e || ')');
  perform tests.as_system();
  -- 4. Pages publiques
  update public.international_settings set enabled = true;
  perform tests.as_user(null, 'anon');
  perform tests.check(exists (select 1 from jsonb_array_elements(public.international_public_info()->'attributeRules') r where r->>'country' = 'FR' and r->>'value' = 'Baskets'), 'Pages publiques : règle « Baskets » publiée');
  perform tests.as_system();
  update public.international_settings set enabled = false;
  -- Nettoyage
  delete from public.intl_shipment_events; delete from public.international_shipments;
  delete from public.intl_pickup_points where id = pt;
  update public.intl_cities c set enabled = a.enabled, customer_rate_per_kg = a.customer_rate_per_kg, supplier_rate_per_kg = a.supplier_rate_per_kg, min_days = a.min_days, max_days = a.max_days from tests.cities_avant_v7 a where a.id = c.id;
  update public.intl_countries set enabled = false;
  update public.products p set category = a.category, subcategory = a.subcategory, descriptive_attributes = a.descriptive_attributes from tests.products_avant_v7 a where a.id = p.id;
end $$;

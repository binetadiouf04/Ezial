-- International v6 : points de retrait complets (WhatsApp, GPS, lien Google Maps) : saisie Admin contrôlée, transmis au
-- choix du point, au suivi client et à la notification « disponible » ; complétude et paiement inchangés.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
delete from public.intl_pickup_points where name like '%(test)%';
drop table if exists tests.cities_avant_v6; create table tests.cities_avant_v6 as select * from public.intl_cities;
update public.intl_cities set enabled = false; update public.intl_countries set enabled = false; update public.intl_pickup_points set enabled = false;
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now(), fee_percent = 2.75;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  paris uuid; pt uuid; pt2 uuid; q jsonb; e text; oid uuid; p jsonb;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';

  -- 1. Saisie Admin : nouveaux champs enregistrés, numéros normalisés
  perform tests.as_user(admin);
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Point Paris (test)', 'address', '1 rue de test, Paris', 'postalCode', '75001',
    'phone', '+33100000000', 'whatsapp', '+33 6 12-34.56 78', 'latitude', '48.8566', 'longitude', '2.3522', 'mapsUrl', 'https://maps.app.goo.gl/abcTest',
    'hours', 'Lun–Sam 10 h–19 h', 'instructions', 'Sonner au 2e', 'enabled', true))->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select whatsapp = '+33612345678' and latitude = 48.8566 and longitude = 2.3522 and maps_url = 'https://maps.app.goo.gl/abcTest' from public.intl_pickup_points where id = pt),
    'Point : WhatsApp normalisé, GPS et lien Google Maps enregistrés');

  -- 2. Contrôles avec messages clairs
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_intl_save(''point'', %L::jsonb)', jsonb_build_object('id', pt, 'name', 'Point Paris (test)', 'whatsapp', '0612345678')));
  perform tests.check(e like 'WhatsApp : numéro au format international%', 'WhatsApp sans indicatif refusé');
  e := tests.err(format('select public.admin_intl_save(''point'', %L::jsonb)', jsonb_build_object('id', pt, 'name', 'Point Paris (test)', 'latitude', '48.8')));
  perform tests.check(e like 'Coordonnées GPS : saisissez la latitude et la longitude ensemble%', 'Latitude sans longitude refusée');
  e := tests.err(format('select public.admin_intl_save(''point'', %L::jsonb)', jsonb_build_object('id', pt, 'name', 'Point Paris (test)', 'latitude', '120', 'longitude', '2')));
  perform tests.check(e like 'Coordonnées GPS invalides%', 'Latitude hors limites refusée');
  e := tests.err(format('select public.admin_intl_save(''point'', %L::jsonb)', jsonb_build_object('id', pt, 'name', 'Point Paris (test)', 'mapsUrl', 'javascript:alert(1)')));
  perform tests.check(e like 'Lien Google Maps%', 'Lien non Google Maps refusé (aucun lien piégé publié)');
  e := tests.err(format('select public.admin_intl_save(''point'', %L::jsonb)', jsonb_build_object('id', pt, 'name', 'Point Paris (test)', 'mapsUrl', 'https://evil.example/maps')));
  perform tests.check(e like 'Lien Google Maps%', 'Lien vers un autre site refusé');
  perform tests.as_system();
  perform tests.check((select whatsapp = '+33612345678' and maps_url is not null from public.intl_pickup_points where id = pt), 'Saisie refusée : données valides conservées');

  -- 3. Complétude inchangée : un point sans adresse ne rend pas la ville proposable
  perform tests.as_user(admin);
  pt2 := (public.admin_intl_save('point', jsonb_build_object('cityId', (select id from public.intl_cities where name = 'Lyon'), 'name', 'Point Lyon (test)', 'phone', '+33100000001',
    'whatsapp', '+33100000001', 'mapsUrl', 'https://www.google.com/maps/place/Lyon', 'enabled', true))->>'id')::uuid;
  perform tests.as_system();
  perform tests.check('point de retrait validé (avec adresse)' = any(ezial_private.intl_city_missing((select id from public.intl_cities where name = 'Lyon'))),
    'Lyon : point sans adresse, ville toujours incomplète (jamais payable)');

  -- 4. Choix du point au paiement : nouveaux champs transmis
  perform tests.as_user(admin);
  perform public.admin_intl_save('city', jsonb_build_object('id', paris, 'enabled', true));
  perform public.admin_intl_save('country', jsonb_build_object('code', 'FR', 'name', 'France', 'enabled', true, 'currency', 'EUR', 'minDays', 3, 'maxDays', 7));
  perform tests.as_user(cust);
  q := public.international_offer();
  p := q->'countries'->0->'cities'->0->'pickupPoints'->0;
  perform tests.check((q->>'available')::boolean and p->>'whatsapp' = '+33612345678' and p->>'mapsUrl' = 'https://maps.app.goo.gl/abcTest'
    and (p->>'latitude')::numeric = 48.8566 and p->>'hours' = 'Lun–Sam 10 h–19 h' and p->>'instructions' = 'Sonner au 2e' and not p ? 'note',
    'Choix du point : adresse, horaires, instructions, WhatsApp, GPS et lien transmis (jamais la note interne)');

  -- 5. Commande, suivi client, notification « disponible »
  oid := (public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)), 'cityId', paris, 'pickupPointId', pt,
    'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000'))->'order'->>'id')::uuid;
  q := public.my_international_shipment(oid);
  perform tests.check(q->'pickupPoint'->>'whatsapp' = '+33612345678' and q->'pickupPoint'->>'mapsUrl' = 'https://maps.app.goo.gl/abcTest'
    and (q->'pickupPoint'->>'longitude')::numeric = 2.3522, 'Détail et suivi de commande : WhatsApp, itinéraire et GPS du point');
  perform tests.as_system();
  update public.orders set payment_status = 'paid' where id = oid;
  update public.order_shops set status = 'ready' where order_id = oid;
  perform ezial_private.intl_set_status(oid, 'available', null, false, admin);
  perform tests.check(exists (select 1 from public.notifications where order_id = oid and title = 'Votre commande est disponible'
    and body like '%1 rue de test, Paris%' and body like '%+33100000000%' and body like '%WhatsApp +33612345678%'), 'Notification « disponible » : adresse, téléphone et WhatsApp du point');

  -- 6. Nettoyage
  delete from public.notifications where order_id = oid;
  delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
  delete from public.intl_pickup_points where id in (pt, pt2);
  update public.intl_cities c set enabled = a.enabled from tests.cities_avant_v6 a where a.id = c.id;
  update public.intl_countries set enabled = false;
end $$;

-- International v8 : « Autre ville de France », envoi par la Poste depuis Paris, Poste payée à part
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
drop table if exists tests.cities_avant_v8; create table tests.cities_avant_v8 as select * from public.intl_cities;
drop table if exists tests.countries_avant_v8; create table tests.countries_avant_v8 as select * from public.intl_countries;
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now(), fee_percent = 2.75;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; other uuid := '00000000-0000-4000-8000-0000000000c2'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  paris uuid; lyon uuid; base jsonb; e text; r jsonb; oid uuid; d jsonb; q jsonb;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into lyon from public.intl_cities where country_code = 'FR' and name = 'Lyon';
  update public.intl_countries set enabled = true where code = 'FR';
  update public.intl_cities set enabled = true, customer_rate_per_kg = coalesce(customer_rate_per_kg, 10) where id in (paris, lyon);
  perform tests.check((select post_forwarding_city_id = paris and jsonb_array_length(post_forwarding_rates) = 7 from public.intl_countries where code = 'FR'),
    'France : envoi par la Poste depuis Paris, grille Colissimo enregistrée');
  perform tests.check(ezial_private.intl_post_estimate('FR', 250) = 5.49 and ezial_private.intl_post_estimate('FR', 251) = 7.59
    and ezial_private.intl_post_estimate('FR', 1000) = 9.59 and ezial_private.intl_post_estimate('FR', 40000) is null, 'Estimation Poste par tranche de poids');

  perform tests.as_user(cust, 'anon');
  q := public.intl_post_forwarding_info();
  perform tests.check(jsonb_array_length(q) = 1 and q->0->>'cityName' = 'Paris' and q->0->>'countryCode' = 'FR', 'Information publique : option Poste proposée pour la France, départ Paris');

  perform tests.as_user(cust);
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000', 'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)));
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', paris)));
  perform tests.check(e like '%point de retrait%', 'Sans Poste : un point de retrait reste obligatoire');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', paris, 'postForwarding', true)));
  perform tests.check(e like '%Adresse postale invalide%', 'Poste : adresse obligatoire');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', paris, 'postForwarding', true,
    'postAddress', jsonb_build_object('address', '12 rue de la Paix', 'postalCode', '1300', 'city', 'Marseille'))));
  perform tests.check(e like '%Code postal invalide (5 chiffres)%', 'Poste : code postal français à 5 chiffres');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', lyon, 'postForwarding', true,
    'postAddress', jsonb_build_object('address', '12 rue de la Paix', 'postalCode', '13001', 'city', 'Marseille'))));
  perform tests.check(e like '%pas proposé pour cette ville%', 'Poste : seulement au départ de Paris');

  r := public.create_international_order(base || jsonb_build_object('cityId', paris, 'postForwarding', true,
    'postAddress', jsonb_build_object('address', '12 rue de la Paix', 'postalCode', '13001', 'city', 'Marseille')));
  oid := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select post_forwarding and post_address = '12 rue de la Paix' and post_postal_code = '13001' and post_city = 'Marseille'
    and pickup_point_id is null and post_estimate is not null from public.international_shipments where order_id = oid), 'Commande Poste : adresse et estimation enregistrées, sans point de retrait');
  perform tests.check((select delivery_fee = (s.pricing->>'priceXof')::int from public.orders o join public.international_shipments s on s.order_id = o.id where o.id = oid),
    'Commande Poste : seul le prix GP jusqu''à Paris est facturé (la Poste est payée à part)');
  perform tests.check((select delivery_address like 'Envoi La Poste depuis Paris — 12 rue de la Paix, 13001 Marseille%' from public.orders where id = oid), 'Adresse de la commande : envoi La Poste');

  perform tests.as_user(cust);
  d := public.intl_post_forwarding_details(oid);
  perform tests.check((d->>'postForwarding')::boolean and d->>'city' = 'Marseille' and d->>'fromCity' = 'Paris', 'Cliente : voit son adresse postale');
  perform tests.as_user(other);
  perform tests.check(public.intl_post_forwarding_details(oid) is null, 'Autre client : rien');
  e := tests.err('select public.admin_intl_post_forwardings()'); perform tests.check(e like '%Accès refusé%', 'Liste Poste : refusée à un client');
  perform tests.as_user(admin);
  perform tests.check(public.admin_intl_post_forwardings() ? oid::text, 'Admin : liste des envois Poste');

  perform tests.as_system();
  delete from public.notifications where order_id = oid;
  delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
  update public.intl_cities c set enabled = a.enabled, customer_rate_per_kg = a.customer_rate_per_kg from tests.cities_avant_v8 a where a.id = c.id;
  update public.intl_countries c set enabled = a.enabled from tests.countries_avant_v8 a where a.code = c.code;
end $$;

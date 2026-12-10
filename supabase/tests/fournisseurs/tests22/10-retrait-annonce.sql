-- International v9 : retrait communiqué à l'arrivée (France), e-mail à la cliente, « autre ville » avec la ville seule, Maroc = Casablanca
select tests.reset();
delete from public.email_outbox;
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
drop table if exists tests.cities_avant_v9; create table tests.cities_avant_v9 as select * from public.intl_cities;
drop table if exists tests.countries_avant_v9; create table tests.countries_avant_v9 as select * from public.intl_countries;
update public.intl_pickup_points set enabled = false;
delete from public.ops_admins where user_id = '00000000-0000-4000-8000-0000000000d1';
insert into public.ops_admins (user_id, email, invited_by) values ('00000000-0000-4000-8000-0000000000d1', 'aide.ops@test.sn', '00000000-0000-4000-8000-0000000000a1');
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now(), fee_percent = 2.75;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; ops uuid := '00000000-0000-4000-8000-0000000000d1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  paris uuid; lyon uuid; partner uuid; base jsonb; e text; o1 uuid; o2 uuid; o3 uuid; r jsonb; q jsonb; d jsonb;
begin
  perform tests.check(not exists (select 1 from public.intl_cities where country_code = 'MA' and name = 'Rabat'), 'Maroc : Rabat retirée, Casablanca seule');
  perform tests.check(not exists (select 1 from public.intl_cities where country_code = 'FR' and not pickup_on_arrival), 'France : retrait annoncé à l''arrivée pour toutes les villes');
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into lyon from public.intl_cities where country_code = 'FR' and name = 'Lyon';
  select id into partner from public.intl_partners where active order by name limit 1;
  update public.intl_countries set enabled = true, min_days = coalesce(min_days, 3), max_days = coalesce(max_days, 7) where code = 'FR';
  update public.intl_cities set enabled = true, partner_id = coalesce(partner_id, partner), customer_rate_per_kg = coalesce(customer_rate_per_kg, 10),
    supplier_rate_per_kg = coalesce(supplier_rate_per_kg, 10) where id in (paris, lyon);
  perform tests.check(cardinality(ezial_private.intl_city_missing(paris)) = 0, 'Paris : ville complète sans point de retrait (adresse annoncée à l''arrivée)');

  perform tests.as_user(cust);
  q := public.international_offer();
  perform tests.check(exists (select 1 from jsonb_array_elements(q->'countries') c, jsonb_array_elements(c->'cities') ci where ci->>'name' = 'Paris' and (ci->>'pickupOnArrival')::boolean),
    'Offre : Paris signalée « adresse communiquée à l''arrivée »');
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000', 'email', 'awa.test@example.com', 'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)));
  r := public.create_international_order(base || jsonb_build_object('cityId', paris));
  o1 := (r->'order'->>'id')::uuid;
  perform tests.check((r->'international'->>'pickupOnArrival')::boolean, 'Commande Paris sans point de retrait acceptée');
  r := public.create_international_order(base || jsonb_build_object('cityId', paris, 'postForwarding', true, 'postAddress', jsonb_build_object('city', 'Marseille')));
  o2 := (r->'order'->>'id')::uuid;
  r := public.create_international_order(base || jsonb_build_object('cityId', lyon));
  o3 := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select delivery_address like '%adresse communiquée à l''arrivée, Paris%' from public.orders where id = o1), 'Adresse de commande : « adresse communiquée à l''arrivée »');
  perform tests.check((select post_forwarding and post_city = 'Marseille' and post_address = '' from public.international_shipments where order_id = o2), 'Autre ville : la ville seule suffit');
  update public.orders set payment_status = 'paid' where id in (o1, o2, o3);
  update public.order_shops set status = 'ready' where order_id in (o1, o2, o3);

  perform tests.as_user(cust);
  e := tests.err(format('select public.admin_intl_set_arrival(array[%L]::uuid[], %L, %L)', o1, '10 rue de test, Paris', '+33600000000'));
  perform tests.check(e like '%Accès refusé%', 'Arrivée : refusée à une cliente');
  perform tests.as_user(ops);
  e := tests.err(format('select public.admin_intl_set_arrival(array[%L, %L]::uuid[], %L, %L)', o1, o3, '10 rue de test, Paris', '+33600000000'));
  perform tests.check(e like '%villes différentes%', 'Arrivée : une seule ville à la fois');
  e := tests.err(format('select public.admin_intl_set_arrival(array[%L]::uuid[], %L, %L)', o1, '10 rue de test, Paris', 'abc'));
  perform tests.check(e like '%Numéro de téléphone invalide%', 'Arrivée : numéro contrôlé');
  r := public.admin_intl_set_arrival(array[o1, o2], '10 rue <test>, 75010 Paris', '+33 6 00 00 00 00', 'Sonner chez Diallo');
  perform tests.check((r->>'updated')::int = 2 and (r->>'emails')::int = 2, 'Arrivée saisie par le rôle opérations : 2 commandes, 2 e-mails');
  perform tests.as_system();
  perform tests.check((select status = 'available' and arrival_phone = '+33 6 00 00 00 00' from public.international_shipments where order_id = o1), 'Colis « disponible » avec adresse et numéro');
  perform tests.check(exists (select 1 from public.notifications where order_id = o1 and body like '%10 rue <test>, 75010 Paris (tél. +33 6 00 00 00 00)%'), 'Notification : adresse et numéro de récupération');
  perform tests.check((select to_email = 'awa.test@example.com' and status = 'pending' and subject like 'Votre commande % est arrivée à Paris'
    and text_body like '%Adresse de récupération : 10 rue <test>, 75010 Paris%' and html_body like '%10 rue &lt;test&gt;%' and html_body not like '%<test>%'
    from public.email_outbox where order_id = o1), 'E-mail en file : adresse, numéro, HTML échappé');
  perform tests.check((select text_body like '%Livraison à domicile%' or text_body like '%par la Poste depuis Paris%' from public.email_outbox where order_id = o1), 'E-mail : possibilité d''envoi par la Poste depuis Paris');
  perform tests.check((select text_body like '%Vous habitez Marseille%' from public.email_outbox where order_id = o2), 'E-mail « autre ville » : envoi par la Poste depuis Paris');
  perform tests.as_user(cust);
  d := public.intl_post_forwarding_details(o1);
  perform tests.check(d->'arrival'->>'phone' = '+33 6 00 00 00 00' and (d->>'pickupOnArrival')::boolean, 'Cliente : voit l''adresse et le numéro de récupération');
  perform tests.as_user(admin);
  perform tests.check(public.admin_intl_set_pickup_on_arrival(lyon, false) = false, 'Réglage : retrait annoncé désactivable par ville (administrateur)');
  perform tests.as_system();
  perform tests.check((select not pickup_on_arrival from public.intl_cities where id = lyon), 'Réglage : enregistré');
  perform tests.as_user(admin);
  perform public.admin_intl_set_pickup_on_arrival(lyon, true);
  perform tests.as_user(ops);
  e := tests.err(format('select public.admin_intl_set_pickup_on_arrival(%L, false)', lyon)); perform tests.check(e <> '', 'Réglage : refusé au rôle opérations');

  perform tests.as_system();
  delete from public.email_outbox; delete from public.notifications where order_id in (o1, o2, o3);
  delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
  update public.intl_cities c set enabled = a.enabled, partner_id = a.partner_id, customer_rate_per_kg = a.customer_rate_per_kg, supplier_rate_per_kg = a.supplier_rate_per_kg
    from tests.cities_avant_v9 a where a.id = c.id;
  update public.intl_countries c set enabled = a.enabled, min_days = a.min_days, max_days = a.max_days from tests.countries_avant_v9 a where a.code = c.code;
  delete from public.ops_admins where user_id = ops;
end $$;

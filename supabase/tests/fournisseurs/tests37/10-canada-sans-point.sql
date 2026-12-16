-- Canada : plus de point de retrait pour les nouvelles commandes, parcours par e-mail de la France, commandes passées
-- intactes (docs/sql/canada-retrait-courriel.sql).
select tests.reset();
delete from public.email_outbox;
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
drop table if exists tests.cities_avant_ca; create table tests.cities_avant_ca as select * from public.intl_cities;
drop table if exists tests.countries_avant_ca; create table tests.countries_avant_ca as select * from public.intl_countries;
drop table if exists tests.points_avant_ca; create table tests.points_avant_ca as select * from public.intl_pickup_points;
delete from public.ops_admins where user_id = '00000000-0000-4000-8000-0000000000d1';
insert into public.ops_admins (user_id, email, invited_by) values ('00000000-0000-4000-8000-0000000000d1', 'aide.ops@test.sn', '00000000-0000-4000-8000-0000000000a1');
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; ops uuid := '00000000-0000-4000-8000-0000000000d1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  mtl uuid; tor uuid; partner uuid; pt uuid; base jsonb; e text; o1 uuid; o2 uuid; r jsonb; q jsonb; m public.email_outbox;
begin
  perform tests.check(not exists (select 1 from public.intl_cities where country_code = 'CA' and not pickup_on_arrival), 'Canada : adresse communiquée à l''arrivée pour toutes les villes');
  perform tests.check(not exists (select 1 from public.intl_pickup_points pp join public.intl_cities ci on ci.id = pp.city_id where ci.country_code = 'CA' and pp.enabled),
    'Canada : aucun point de retrait actif');
  select id into mtl from public.intl_cities where country_code = 'CA' and name = 'Montréal';
  select id into tor from public.intl_cities where country_code = 'CA' and name = 'Toronto';
  select id into partner from public.intl_partners where active order by name limit 1;
  update public.intl_countries set enabled = true, min_days = coalesce(min_days, 5), max_days = coalesce(max_days, 10) where code = 'CA';
  update public.intl_cities set enabled = true, partner_id = coalesce(partner_id, partner), customer_rate_per_kg = coalesce(customer_rate_per_kg, 10),
    supplier_rate_per_kg = coalesce(supplier_rate_per_kg, 10) where id in (mtl, tor);
  perform tests.check(cardinality(ezial_private.intl_city_missing(mtl)) = 0, 'Montréal : ville complète sans point de retrait');
  -- Point d'avant (ancienne adresse enregistrée chez une cliente), réactivé par erreur : jamais proposé ni accepté.
  insert into public.intl_pickup_points (city_id, name, address, enabled) values (mtl, 'Ancien point Montréal', '261 boulevard Test, Montréal', true) returning id into pt;

  perform tests.as_user(cust);
  q := public.international_offer();
  perform tests.check(exists (select 1 from jsonb_array_elements(q->'countries') c, jsonb_array_elements(c->'cities') ci where ci->>'name' = 'Montréal' and (ci->>'pickupOnArrival')::boolean),
    'Offre : Montréal signalée « adresse communiquée à l''arrivée »');
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+15145550123', 'email', 'awa.ca@example.com', 'recipientName', 'Awa Diop', 'recipientPhone', '+15145550123',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)));
  e := tests.err(format('select public.create_international_order(%L::jsonb)', base || jsonb_build_object('cityId', mtl, 'pickupPointId', pt)));
  perform tests.check(e like 'Au Canada, l''adresse de récupération est envoyée par e-mail%' and e not like '%point de retrait%',
    'Nouvelle commande Canada avec un ancien point de retrait : refusée, message clair');
  r := public.create_international_order(base || jsonb_build_object('cityId', mtl));
  o1 := (r->'order'->>'id')::uuid;
  perform tests.check((r->'international'->>'pickupOnArrival')::boolean and r->'international'->>'pickupPoint' is null, 'Commande Montréal sans point de retrait acceptée');
  perform tests.as_user(admin);
  perform public.admin_intl_set_pickup_on_arrival(tor, false);
  perform tests.as_user(cust);
  r := public.create_international_order(base || jsonb_build_object('cityId', tor, 'email', 'pas-une-adresse'));
  o2 := (r->'order'->>'id')::uuid;
  perform tests.check(o2 is not null, 'Canada : aucun point exigé, même si le réglage de la ville a été modifié');
  perform tests.as_user(admin);
  perform public.admin_intl_set_pickup_on_arrival(tor, true);
  perform tests.as_system();
  perform tests.check((select pickup_point_id is null and country_code = 'CA' from public.international_shipments where order_id = o1), 'Expédition Canada enregistrée sans point');
  perform tests.check((select delivery_address like '%adresse communiquée à l''arrivée, Montréal (Canada)%' from public.orders where id = o1), 'Adresse de commande : « adresse communiquée à l''arrivée »');

  -- Garde-fou en base (insertion directe) ; une ligne existante reste modifiable (historique conservé).
  e := tests.err(format('insert into public.international_shipments (order_id, country_code, city_id, pickup_point_id) values (%L, ''CA'', %L, %L)', gen_random_uuid(), mtl, pt));
  perform tests.check(e like 'Au Canada, l''adresse de récupération%', 'Garde-fou : aucune nouvelle expédition Canada avec un point');
  e := tests.err(format('update public.international_shipments set pickup_point_id = %L where order_id = %L', pt, o2));
  perform tests.check(e = 'aucune erreur' and (select pickup_point_id = pt from public.international_shipments where order_id = o2), 'Commandes passées : expédition existante avec point conservée');
  update public.international_shipments set pickup_point_id = null where order_id = o2;

  -- Parcours e-mail de la France : même déclencheur (arrivée saisie), mêmes destinataires, contenu canadien.
  update public.orders set payment_status = 'paid' where id in (o1, o2);
  update public.order_shops set status = 'ready' where order_id in (o1, o2);
  -- Même si une ville de départ « Poste » était réglée pour le Canada, la consigne française n'apparaît jamais.
  update public.intl_countries set post_forwarding_city_id = mtl where code = 'CA';
  perform tests.as_user(ops);
  r := public.admin_intl_set_arrival(array[o1], '1234 rue Sainte-Catherine Ouest, Montréal (QC) H3G 1P1', '+1 514 555 0199', 'Du lundi au samedi, 10 h – 18 h');
  perform tests.check((r->>'updated')::int = 1 and (r->>'emails')::int = 1 and jsonb_array_length(r->'withoutEmail') = 0, 'Arrivée Montréal : 1 colis, 1 e-mail');
  perform tests.as_system();
  select * into m from public.email_outbox where order_id = o1;
  perform tests.check(m.to_email = 'awa.ca@example.com' and m.kind = 'intl_arrival' and m.status = 'pending' and m.subject like 'Votre commande % est arrivée à Montréal',
    'E-mail Canada en file : destinataire de la commande, même objet que la France');
  perform tests.check(m.text_body like '%est arrivée à Montréal (Canada)%' and m.text_body like '%Adresse de récupération : 1234 rue Sainte-Catherine Ouest%'
    and m.text_body like '%Téléphone : +1 514 555 0199%' and m.text_body like '%/compte/commande/%' and m.html_body like '%Sainte-Catherine%',
    'E-mail Canada : mêmes informations de commande (numéro, adresse, téléphone, suivi)');
  perform tests.check(lower(m.text_body || m.html_body) not like '%point de retrait%' and lower(m.text_body || m.html_body) not like '%poste%'
    and m.text_body not like '%France%' and m.text_body not like '%Paris%' and m.html_body not like '%Paris%',
    'E-mail Canada : aucune mention de point de retrait ni de consigne propre à la France');
  perform tests.check(exists (select 1 from public.notifications where order_id = o1 and body like '%1234 rue Sainte-Catherine Ouest%'), 'Notification Canada : adresse de récupération');
  perform tests.as_user(ops);
  r := public.admin_intl_set_arrival(array[o2], '45 rue Test, Toronto (ON)', '+1 416 555 0100');
  perform tests.check((r->>'emails')::int = 0 and r->'withoutEmail' ? (select order_number from public.orders where id = o2),
    'Arrivée : commande sans adresse e-mail valide signalée par son numéro');
  perform tests.as_user(cust);
  q := public.intl_post_forwarding_details(o1);
  perform tests.check(q->'arrival'->>'phone' = '+1 514 555 0199' and (q->>'pickupOnArrival')::boolean and not (q->>'postForwarding')::boolean, 'Cliente Canada : adresse et numéro visibles, aucun envoi par la Poste');

  perform tests.as_system();
  delete from public.email_outbox; delete from public.notifications where order_id in (o1, o2);
  delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
  delete from public.intl_pickup_points where id = pt;
  update public.intl_cities c set enabled = a.enabled, partner_id = a.partner_id, customer_rate_per_kg = a.customer_rate_per_kg,
    supplier_rate_per_kg = a.supplier_rate_per_kg, pickup_on_arrival = a.pickup_on_arrival from tests.cities_avant_ca a where a.id = c.id;
  update public.intl_countries c set enabled = a.enabled, min_days = a.min_days, max_days = a.max_days, post_forwarding_city_id = a.post_forwarding_city_id from tests.countries_avant_ca a where a.code = c.code;
  update public.intl_pickup_points p set enabled = a.enabled from tests.points_avant_ca a where a.id = p.id;
  delete from public.ops_admins where user_id = ops;
end $$;
select tests.reset();

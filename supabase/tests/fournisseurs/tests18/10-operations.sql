-- Admin opérations : invitation, acceptation, périmètre limité (côté serveur), révocation immédiate ; tickets ; Yóbbal.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
delete from public.intl_pickup_points where name like '%(test)%';
delete from public.ops_admins; delete from public.ops_invitations;
drop table if exists tests.cities_avant_ops; create table tests.cities_avant_ops as select * from public.intl_cities;
update public.intl_cities set enabled = false; update public.intl_countries set enabled = false; update public.intl_pickup_points set enabled = false;
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now();
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', descriptive_attributes = '{}' where id in ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e3');
do $$
declare owner uuid := '00000000-0000-4000-8000-0000000000a1'; ops uuid := '00000000-0000-4000-8000-0000000000d1'; unconf uuid := '00000000-0000-4000-8000-0000000000d2';
  cust uuid := '00000000-0000-4000-8000-0000000000c1'; cust2 uuid := '00000000-0000-4000-8000-0000000000c2';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  e3 uuid := '00000000-0000-4000-8000-0000000000e3'; f3 uuid := '00000000-0000-4000-8000-0000000000f3';
  paris uuid; pt uuid; o1 uuid; o2 uuid; r jsonb; t jsonb; e text; inv uuid; b uuid;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  -- 1. Compte principal
  perform tests.check((select user_id from public.admin_owner) = owner, 'Compte principal = ezialpro@hotmail.com (par son identifiant)');
  perform tests.as_user(owner);
  perform tests.check(public.staff_access()->>'role' = 'owner', 'Compte principal reconnu');
  -- 2. Invitation
  inv := (public.owner_ops_invite('  Aide.Ops@Test.sn ')->>'id')::uuid;
  perform public.owner_ops_invite('pas.confirme@test.sn');
  r := public.owner_ops_list();
  perform tests.check(jsonb_array_length(r->'invitations') = 2 and jsonb_array_length(r->'active') = 0, 'Invitations en attente listées, aucun accès actif');
  perform tests.check(public.owner_ops_invite('aide.ops@test.sn')->>'id' = inv::text, 'Réinviter le même courriel : pas de doublon');
  e := tests.err($q$select public.owner_ops_invite('pas-un-courriel')$q$);
  perform tests.check(e like 'Adresse courriel invalide%', 'Courriel invalide refusé');
  perform tests.as_user(cust);
  e := tests.err($q$select public.owner_ops_invite('pirate@test.sn')$q$);
  perform tests.check(e like 'Réservé au compte principal%', 'Une cliente ne peut pas inviter');
  perform tests.check(public.staff_access()->>'role' is null, 'Cliente : aucun rôle du personnel');
  -- 3. Acceptation à la connexion (courriel confirmé seulement)
  perform tests.as_user(unconf);
  perform tests.check(public.staff_access()->>'role' is null, 'Courriel non confirmé : invitation non acceptée');
  perform tests.as_user(ops);
  e := tests.err('select public.ops_tickets()');
  perform tests.check(e like 'Accès refusé%', 'Avant acceptation : aucun ticket');
  perform tests.check(public.staff_access()->>'role' = 'ops', 'Connexion de la personne invitée : rôle opérations');
  perform tests.as_system();
  perform tests.check(exists (select 1 from public.ops_invitations where id = inv and accepted_by = ops) and not exists (select 1 from public.admins where user_id = ops),
    'Invitation liée à son compte ; jamais ajoutée aux administrateurs');
  -- 4. Périmètre côté serveur
  perform tests.as_user(ops);
  for e in select x from unnest(array['select public.owner_ops_list()', $q$select public.owner_ops_invite('x@test.sn')$q$, 'select public.admin_intl_overview()',
      $q$select public.admin_intl_save('settings', '{"enabled": true}'::jsonb)$q$, $q$select public.admin_intl_seo_save('main', '{"h1": "Piratage du titre"}'::jsonb)$q$,
      'select public.admin_supplier_requests()']) x loop
    perform tests.check(tests.err(e) not like 'aucune erreur', 'Opérations : refusé côté serveur → ' || left(e, 60));
  end loop;
  -- 5. Tickets (commande GP de test)
  perform tests.as_user(owner);
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Point Paris (test)', 'address', '1 rue de test', 'phone', '+33100000000', 'whatsapp', '+33600000000', 'enabled', true))->>'id')::uuid;
  perform public.admin_intl_save('city', jsonb_build_object('id', paris, 'enabled', true, 'customerRatePerKg', 10, 'supplierRatePerKg', 10, 'minDays', 3, 'maxDays', 7));
  perform public.admin_intl_save('country', jsonb_build_object('code', 'FR', 'name', 'France', 'enabled', true, 'currency', 'EUR', 'minDays', 3, 'maxDays', 7));
  perform tests.as_user(cust);
  o1 := (public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 2)), 'cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000'))->'order'->>'id')::uuid;
  o2 := (public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000',
    'items', jsonb_build_array(jsonb_build_object('productId', e3, 'variantId', f3, 'quantity', 1)), 'cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612340000'))->'order'->>'id')::uuid;
  perform tests.as_user(ops);
  r := public.ops_tickets('awaiting_payment', null);
  perform tests.check(exists (select 1 from jsonb_array_elements(r) x where x->>'orderId' = o1::text), 'Paiement en ligne en attente : ticket identifié (« awaiting_payment »)');
  perform tests.check(not exists (select 1 from jsonb_array_elements(public.ops_tickets('to_prepare', null)) x where x->>'orderId' = o1::text), 'Paiement en attente : exclu de « À préparer »');
  perform tests.as_system();
  update public.orders set payment_status = 'paid' where id in (o1, o2);
  perform tests.as_user(ops);
  perform tests.check(exists (select 1 from jsonb_array_elements(public.ops_tickets('to_prepare', null)) x where x->>'orderId' = o1::text), 'Payée, boutique pas prête : « À préparer »');
  t := public.ops_ticket(o1);
  perform tests.check(t->>'kind' = 'gp' and t->'gp'->'pickupPoint'->>'whatsapp' = '+33600000000' and jsonb_array_length(t->'shops') >= 1
    and (t->'shops'->0->'items'->0->>'quantity')::int = 2 and t->>'parcelCode' is not null, 'Détail du ticket : articles et quantités par boutique, point de retrait, identifiant du colis');
  perform tests.check(position('delivery_code' in t::text) = 0 and position('deliveryCode' in t::text) = 0 and position('pickup_code' in t::text) = 0
    and position('commission' in t::text) = 0, 'Ticket : aucun code secret de remise, aucune donnée financière');
  perform tests.check((select count(*) from jsonb_array_elements(public.ops_tickets('all', (select order_number from public.orders where id = o1))) x where x->>'orderId' = o1::text) = 1,
    'Recherche par numéro de commande');
  perform tests.check(public.ops_ticket(o1)->>'parcelCode' = public.ops_ticket(o1)->>'parcelCode', 'Identifiant du colis stable (réimpression identique)');
  -- Statut GP : mêmes contrôles que l'Admin, auteur enregistré
  e := tests.err(format('select public.ops_ticket_gp_update(%L, %L)', o1, 'handed_over'));
  perform tests.check(e like '%pas prêtes%', 'Statut refusé tant que les boutiques ne sont pas prêtes (règle existante)');
  perform tests.as_system();
  update public.order_shops set status = 'ready' where order_id in (o1, o2);
  perform tests.as_user(ops);
  perform public.ops_ticket_gp_update(o1, null, 'delayed', false);
  perform tests.as_system();
  perform tests.check(exists (select 1 from public.intl_shipment_events where order_id = o1 and incident = 'delayed' and actor = ops), 'Incident enregistré avec son auteur et sa date');
  -- 6. Yóbbal : association (compte principal), un seul envoi actif par colis
  perform tests.as_user(ops);
  e := tests.err(format('select public.admin_intl_link_yobbal(array[%L]::uuid[], %L::jsonb)', o1, '{"parcelId": "0198f53b-31d7-7000-8000-123456789002", "reference": "YP-2026-1234"}'));
  perform tests.check(e like 'Accès refusé%', 'Opérations : association Yóbbal refusée (compte principal)');
  perform tests.as_user(owner);
  r := public.admin_intl_link_yobbal(array[o1, o2], '{"parcelId": "0198f53b-31d7-7000-8000-123456789002", "reference": "YP-2026-1234", "departureDate": "2026-12-02T10:00:00.000Z", "destinationCity": "Paris", "destinationCountry": "France"}'::jsonb);
  b := (r->>'batchId')::uuid;
  perform tests.check((r->>'linked')::int = 2 and (select yobbal_reference = 'YP-2026-1234' and yobbal_destination = 'Paris · France' from public.intl_batches where id = b),
    'Deux colis de Paris associés en une action à l''envoi YP-2026-1234');
  e := tests.err(format('select public.admin_intl_link_yobbal(array[%L]::uuid[], %L::jsonb)', o1, '{"parcelId": "0198f53b-31d7-7000-8000-123456789099", "reference": "YP-2026-9999"}'));
  perform tests.check(e like 'Colis déjà associés à un autre envoi Yóbbal%', 'Un colis ne peut pas être associé à deux envois actifs');
  -- 7. Suivi : seulement pour la cliente de la commande
  perform tests.as_user(cust);
  perform tests.check(public.my_yobbal_parcel(o1)->>'parcelId' = '0198f53b-31d7-7000-8000-123456789002', 'Cliente : son envoi Yóbbal est trouvé');
  perform tests.as_user(cust2);
  perform tests.check(public.my_yobbal_parcel(o1) is null, 'Autre cliente : rien (commande qui ne lui appartient pas)');
  -- 8. Révocation immédiate (même session)
  perform tests.as_user(owner);
  perform public.owner_ops_revoke(ops);
  perform tests.as_user(ops);
  e := tests.err('select public.ops_tickets()');
  perform tests.check(e like 'Accès refusé%', 'Révocation : accès coupé immédiatement, même session ouverte');
  perform tests.check(public.staff_access()->>'role' is null, 'Révocation : plus de rôle (l''ancienne invitation ne redonne rien)');
  perform tests.as_system();
  select id into inv from public.ops_invitations where email = 'pas.confirme@test.sn';
  perform tests.as_user(owner);
  perform public.owner_ops_cancel(inv);
  perform tests.check(jsonb_array_length(public.owner_ops_list()->'invitations') = 0, 'Invitation annulée');
  -- Nettoyage
  perform tests.as_system();
  delete from public.notifications where order_id in (o1, o2);
  delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
  delete from public.intl_pickup_points where id = pt;
  update public.intl_cities c set enabled = a.enabled, customer_rate_per_kg = a.customer_rate_per_kg, supplier_rate_per_kg = a.supplier_rate_per_kg, min_days = a.min_days, max_days = a.max_days from tests.cities_avant_ops a where a.id = c.id;
  update public.intl_countries set enabled = false;
  delete from public.ops_admins; delete from public.ops_invitations;
end $$;

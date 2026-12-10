-- International v10 : Retrait GP payable par Wave, Orange Money ou carte ; plus de condition « carte » pour l'ouvrir
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
update public.intl_pickup_points set enabled = false;
-- Carte éteinte et API non prête : le Retrait GP doit rester ouvert aux comptes de test.
update public.card_payment_settings set enabled = false, api_ready = false, api_environment = 'test', api_checked_at = now() - interval '1 day', fee_percent = 3.2;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; other uuid := '00000000-0000-4000-8000-0000000000c2';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  paris uuid; partner uuid; base jsonb; r jsonb; o_om uuid; o_wave uuid; o_card uuid; o_bad uuid; fin jsonb;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into partner from public.intl_partners where active order by name limit 1;
  update public.intl_countries set enabled = true, min_days = coalesce(min_days, 3), max_days = coalesce(max_days, 7) where code = 'FR';
  update public.intl_cities set enabled = true, pickup_on_arrival = true, partner_id = coalesce(partner_id, partner), customer_rate_per_kg = coalesce(customer_rate_per_kg, 10),
    supplier_rate_per_kg = coalesce(supplier_rate_per_kg, 10) where id = paris;
  update public.international_settings set enabled = false where id;

  perform tests.check(ezial_private.intl_open(cust), 'Retrait GP ouvert au compte de test sans carte disponible');
  perform tests.check(not ezial_private.intl_open(other), 'Retrait GP fermé aux autres tant que l''international est désactivé');
  perform tests.check(not ezial_private.intl_open(null), 'Retrait GP fermé sans compte');

  -- Carte disponible (compte de test) pour les commandes par carte.
  update public.card_payment_settings set api_ready = true, api_checked_at = now() where id;
  perform tests.as_user(cust);
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+15145550000', 'recipientName', 'Awa Diop', 'recipientPhone', '+15145550000', 'cityId', paris,
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)));
  r := public.create_international_order(base || jsonb_build_object('paymentMethod', 'orange_money')); o_om := (r->'order'->>'id')::uuid;
  perform tests.check(r->'order'->>'payment_method' = 'orange_money', 'Commande GP payée par Orange Money');
  r := public.create_international_order(base || jsonb_build_object('paymentMethod', 'wave')); o_wave := (r->'order'->>'id')::uuid;
  perform tests.check(r->'order'->>'payment_method' = 'wave', 'Commande GP payée par Wave');
  r := public.create_international_order(base || jsonb_build_object('paymentMethod', 'card')); o_card := (r->'order'->>'id')::uuid;
  perform tests.check(r->'order'->>'payment_method' = 'card', 'Commande GP payée par carte');
  r := public.create_international_order(base || jsonb_build_object('paymentMethod', 'paypal')); o_bad := (r->'order'->>'id')::uuid;
  perform tests.check(r->'order'->>'payment_method' = 'card', 'Moyen inconnu : carte par défaut (jamais PayPal)');
  r := public.create_international_order(base); 
  perform tests.check(r->'order'->>'payment_method' = 'card', 'Sans moyen indiqué : carte (comme avant)');
  perform tests.check((r->'order'->>'total_amount')::int > (r->'order'->>'products_subtotal')::int, 'Frais d''expédition toujours ajoutés au total');

  perform tests.as_system();
  update public.orders set payment_status = 'paid' where id in (o_om, o_card);
  perform tests.as_user('00000000-0000-4000-8000-0000000000a1');
  fin := public.admin_intl_finance(now() - interval '1 day', now() + interval '1 day');
  perform tests.as_system();
  perform tests.check((fin->>'paymentFeesXof')::int = (select round(total_amount * 3.2 / 100.0)::int from public.orders where id = o_card),
    'Finance : frais carte (3,2 %) comptés sur la seule commande payée par carte');
end $$;

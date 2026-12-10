-- International v14 : 500 FCFA de collecte par boutique (récupération à Dakar et dépôt chez le GP)
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active', name = 'Top test', descriptive_attributes = '{}'::jsonb
 where id in ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e2');
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  e2 uuid := '00000000-0000-4000-8000-0000000000e2'; f2 uuid := '00000000-0000-4000-8000-0000000000f2';
  paris uuid; partner uuid; gp1 int; gp2 int; q jsonb; r jsonb; one jsonb; two jsonb;
begin
  perform tests.check((select shop_id from public.products where id = e1) <> (select shop_id from public.products where id = e2), 'Banc : deux articles de deux boutiques');
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into partner from public.intl_partners where active order by name limit 1;
  update public.intl_countries set enabled = true, min_days = coalesce(min_days, 3), max_days = coalesce(max_days, 7) where code = 'FR';
  update public.intl_cities set enabled = true, pickup_on_arrival = true, partner_id = coalesce(partner_id, partner), customer_rate_per_kg = 10, supplier_rate_per_kg = 10 where id = paris;
  one := jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1));
  two := one || jsonb_build_array(jsonb_build_object('productId', e2, 'variantId', f2, 'quantity', 1));
  gp1 := (ezial_private.intl_quote_cart(paris, (ezial_private.intl_cart_weight(one)->>'totalG')::int, false)->>'priceXof')::int;
  gp2 := (ezial_private.intl_quote_cart(paris, (ezial_private.intl_cart_weight(two)->>'totalG')::int, false)->>'priceXof')::int;

  perform tests.as_user(cust);
  q := public.international_quote(paris, one);
  perform tests.check((q->>'priceXof')::int = gp1 + 500 and (q->>'collectXof')::int = 500 and (q->>'shopCount')::int = 1, '1 boutique : GP + 500 FCFA de collecte');
  q := public.international_quote(paris, two);
  perform tests.check((q->>'priceXof')::int = gp2 + 1000 and (q->>'collectXof')::int = 1000, '2 boutiques : GP + 2 × 500 FCFA de collecte');
  r := public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000', 'recipientName', 'Awa Diop',
         'recipientPhone', '+33612340000', 'cityId', paris, 'paymentMethod', 'orange_money', 'items', two));
  perform tests.check((r->'order'->>'delivery_fee')::int = gp2 + 1000, 'Commande : collecte comprise dans les frais d''expédition');
  perform tests.as_system();
  perform tests.check((select (pricing->>'collectXof')::int = 1000 from public.international_shipments where order_id = (r->'order'->>'id')::uuid), 'Envoi : détail de la collecte enregistré');
  perform tests.check((select (c->>'fromXof')::int from jsonb_array_elements(ezial_private.intl_destinations(false)) x, jsonb_array_elements(x->'cities') c where c->>'name' = 'Paris')
    = (ezial_private.intl_quote_cart(paris, 0, false)->>'priceXof')::int + 500, 'Prix « à partir de » : 1 boutique de collecte comprise');
end $$;

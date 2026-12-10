-- International v11 : frais fixes supprimés ; colis ≤ 500 g sans parfum à moitié prix
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
delete from public.intl_product_weights where product_id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  paris uuid; partner uuid; v_full jsonb; v_full650 jsonb; q jsonb; r jsonb; one jsonb; two jsonb;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into partner from public.intl_partners where active order by name limit 1;
  update public.intl_countries set enabled = true, min_days = coalesce(min_days, 3), max_days = coalesce(max_days, 7) where code = 'FR';
  update public.intl_cities set enabled = true, pickup_on_arrival = true, partner_id = coalesce(partner_id, partner), customer_rate_per_kg = 10, supplier_rate_per_kg = 10 where id = paris;
  perform tests.check(not exists (select 1 from public.intl_cities where customer_fixed <> 0 or customer_fixed_xof <> 0), 'Frais fixes supprimés partout');
  perform tests.check(exists (select 1 from ezial_private.intl_v11_frais_fixes), 'Anciens frais fixes gardés pour le retour arrière');
  insert into public.intl_product_weights (product_id, weight_g) values (e1, 100);
  one := jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1));
  two := jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 6));
  v_full := ezial_private.intl_quote(paris, 150);
  v_full650 := ezial_private.intl_quote(paris, 650);

  perform tests.as_user(cust);
  q := public.international_quote(paris, one);
  perform tests.check((q->>'priceXof')::int = round((v_full->>'priceXof')::numeric / 2)::int, 'Colis de 150 g sans parfum : prix divisé par deux (' || (q->>'priceXof') || ' FCFA au lieu de ' || (v_full->>'priceXof') || ')');
  q := public.international_quote(paris, two);
  perform tests.check((q->>'priceXof')::int = (v_full650->>'priceXof')::int, 'Colis de 650 g : prix normal');
  r := public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612340000', 'recipientName', 'Awa Diop',
         'recipientPhone', '+33612340000', 'cityId', paris, 'paymentMethod', 'orange_money', 'items', one));
  perform tests.check((r->'order'->>'delivery_fee')::int = round((v_full->>'priceXof')::numeric / 2)::int, 'Commande : le petit colis est facturé à moitié prix');
  perform tests.as_system();
  update public.products set category = 'parfums', subcategory = 'huiles-brumes' where id = e1;
  perform tests.as_user(cust);
  q := public.international_quote(paris, one);
  perform tests.check((q->>'priceXof')::int = (v_full->>'priceXof')::int, 'Parfum de 150 g : prix normal (pas de moitié prix)');
  perform tests.as_system();
  update public.products set category = 'vetements', subcategory = 'femme' where id = e1;
  perform tests.check((select (c->>'fromXof')::int from jsonb_array_elements(ezial_private.intl_destinations(false)) x, jsonb_array_elements(x->'cities') c where c->>'name' = 'Paris')
    = round((ezial_private.intl_quote(paris, 0)->>'priceXof')::numeric / 2)::int, 'Prix « à partir de » : petit colis à moitié prix');
  delete from public.intl_product_weights where product_id = e1;
end $$;

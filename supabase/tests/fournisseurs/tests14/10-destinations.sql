-- International v4 : États-Unis et Maroc préconfigurés mais jamais proposés tant qu'incomplets ; coût GP dans la devise de la
-- destination ; marge par expédition ; non-régression France et Canada.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
delete from public.intl_pickup_points where name like '%(test)%';
update public.intl_cities set enabled = false; update public.intl_countries set enabled = false; update public.intl_pickup_points set enabled = false;
update public.intl_fx_rates set manual_xof_per_unit = null where currency in ('CAD', 'USD', 'MAD');
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now(), fee_percent = 2.75;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', descriptive_attributes = '{"Type de vêtement": ["Robe longue"]}' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  ny uuid; rabat uuid; paris uuid; montreal uuid; pt uuid; q jsonb; m jsonb; e text; oid uuid; b jsonb; s public.international_shipments; miss text[];
begin
  select id into ny from public.intl_cities where name = 'New York';
  select id into rabat from public.intl_cities where name = 'Rabat';
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into montreal from public.intl_cities where name = 'Montréal';

  -- 1. Préconfiguration : rien d'inventé, tout désactivé
  perform tests.check((select count(*) from public.intl_countries where code in ('US', 'MA') and not enabled) = 2
    and (select currency from public.intl_countries where code = 'US') = 'USD' and (select currency from public.intl_countries where code = 'MA') = 'MAD',
    'États-Unis (USD) et Maroc (MAD) créés, désactivés');
  perform tests.check((select count(*) from public.intl_cities where name in ('New York', 'Rabat', 'Casablanca') and not enabled and customer_rate_per_kg is null and supplier_rate_per_kg is null
                        and customer_fixed_xof = 1500 and internal_cost_xof = 1500 and min_billable_kg = 1 and partner_id = (select id from public.intl_partners where name = 'Yóbbal GP')) = 3,
    'New York, Rabat, Casablanca : aucun tarif saisi, 1 500 FCFA de frais logistiques, minimum 1 kg, partenaire Yóbbal');
  perform tests.check((select note like '20 USD/kg%coût facturé par le GP ou du tarif client%' from public.intl_cities where id = ny), 'New York : 20 USD/kg noté, sans le confondre avec un tarif');
  perform tests.check((select count(*) from public.intl_pickup_points pp join public.intl_cities ci on ci.id = pp.city_id where ci.country_code in ('US', 'MA')) = 0, 'Aucune adresse de point inventée');
  miss := ezial_private.intl_city_missing(ny);
  perform tests.check('tarif client / kg' = any(miss) and 'coût GP / kg' = any(miss) and 'taux de change USD' = any(miss) and 'délai de livraison' = any(miss)
    and 'point de retrait validé (avec adresse)' = any(miss), 'New York : ce qui manque est listé (tarif, coût GP, taux, délai, point)');

  -- 2. Activée mais incomplète : jamais proposée au paiement
  perform tests.as_user(admin);
  perform public.admin_intl_save('country', jsonb_build_object('code', 'US', 'name', 'États-Unis', 'enabled', true, 'currency', 'USD'));
  perform public.admin_intl_save('city', jsonb_build_object('id', ny, 'enabled', true));
  perform tests.as_user(cust);
  q := public.international_offer();
  perform tests.check(not coalesce((q->>'available')::boolean, false), 'New York activée mais incomplète : non proposée');
  e := tests.err(format('select public.create_international_order(%L::jsonb)', jsonb_build_object('cityId', ny, 'items', '[]'::jsonb)));
  perform tests.check(e is not null, 'Commande vers une destination incomplète impossible');

  -- 3. L'admin complète New York (valeurs de test) : proposée, prix calculé en FCFA
  perform tests.as_user(admin);
  perform public.admin_intl_save('fx', jsonb_build_object('currency', 'USD', 'manualXofPerUnit', 600));
  perform public.admin_intl_save('city', jsonb_build_object('id', ny, 'customerRatePerKg', 20, 'supplierRatePerKg', 15));
  perform tests.as_system();
  perform tests.check(not (select 'tarif client / kg' = any(ezial_private.intl_city_missing(ny))), 'Tarif client saisi : retiré de la liste');
  perform tests.as_user(admin);
  perform public.admin_intl_save('country', jsonb_build_object('code', 'US', 'name', 'États-Unis', 'enabled', true, 'currency', 'USD', 'minDays', 5, 'maxDays', 10));
  perform tests.as_system();
  perform tests.check(ezial_private.intl_city_missing(ny) = array['point de retrait validé (avec adresse)'], 'Reste seulement le point de retrait');
  perform tests.as_user(admin);
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', ny, 'name', 'Point NY (test)', 'address', '', 'enabled', true))->>'id')::uuid;
  perform tests.as_system();
  perform tests.check(cardinality(ezial_private.intl_city_missing(ny)) = 1, 'Point sans adresse : refusé comme incomplet');
  perform tests.as_user(admin);
  perform public.admin_intl_save('point', jsonb_build_object('id', pt, 'name', 'Point NY (test)', 'address', 'Adresse de test', 'phone', '+12125550000', 'enabled', true));
  perform tests.as_system();
  perform tests.check(cardinality(ezial_private.intl_city_missing(ny)) = 0, 'New York complète');
  perform tests.as_user(admin);
  perform tests.as_user(cust);
  q := public.international_offer();
  perform tests.check((q->>'available')::boolean and (q->'countries'->0->>'code') = 'US' and (q->'countries'->0->>'currency') = 'USD'
    and (q->'countries'->0->'cities'->0->>'fromXof')::int = 20 * 600 + 1500, 'New York proposée : à partir de 1 kg × 20 USD × 600 + 1 500 FCFA');
  q := public.international_quote(ny, jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 4)));
  perform tests.check((q->>'priceXof')::int = round(1.65 * 20 * 600)::int + 1500 and (q->>'weightG')::int = 1650 and not q ? 'supplierRatePerKg',
    'Devis 1,65 kg : proportionnel au-delà de 1 kg, frais logistiques intégrés, aucun coût interne exposé');

  -- 4. Commande, marge par expédition, coût GP en USD malgré un partenaire en EUR
  oid := (public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+12125550001',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 4)), 'cityId', ny, 'pickupPointId', pt,
    'recipientName', 'Awa Diop', 'recipientPhone', '+12125550001'))->'order'->>'id')::uuid;
  perform tests.as_system();
  select * into s from public.international_shipments where order_id = oid;
  perform tests.check(s.currency = 'USD' and s.fx_xof_per_unit = 600 and s.fee_xof = round(1.65 * 20 * 600)::int + 1500, 'Commande New York : USD et taux enregistrés');
  m := ezial_private.intl_shipment_margin(oid);
  perform tests.check((m->>'provisional')::boolean and (m->>'supplierCostXof')::int = round(1650 / 1000.0 * 15 * 600)::int
    and (m->>'marginXof')::int = s.fee_xof - 1500 - round(1650 / 1000.0 * 15 * 600)::int, 'Marge estimée : prix − 1 500 FCFA − coût GP (15 USD/kg)');
  update public.orders set payment_status = 'paid' where id = oid;
  update public.order_shops set status = 'ready' where order_id = oid;
  perform tests.as_user(admin);
  perform tests.check((select x->'margin'->>'marginXof' from jsonb_array_elements(public.admin_intl_orders()) x where x->>'orderId' = oid::text) is not null, 'Marge affichée dans la liste Admin');
  b := public.admin_intl_batch_create(array[oid]);
  perform tests.check((select x->'budget'->>'currency' from jsonb_array_elements(public.admin_intl_batches()) x where x->>'id' = b->>'id') = 'USD',
    'Budget du groupage en USD (devise de la destination), même avec un partenaire facturé en EUR');
  perform public.admin_intl_batch_update((b->>'id')::uuid, jsonb_build_object('paidAmount', 30, 'extraFeesXof', 0));
  perform tests.as_system();
  m := ezial_private.intl_shipment_margin(oid);
  perform tests.check(not (m->>'provisional')::boolean and (m->>'supplierCostXof')::int = 30 * 600 and (m->>'marginXof')::int = s.fee_xof - 1500 - 18000,
    'Groupage payé (30 USD) : marge réelle de l''expédition');

  -- 5. Droits et validations
  perform tests.as_user(cust);
  e := tests.err(format('select ezial_private.intl_shipment_margin(%L)', oid));
  perform tests.check(e like '%permission denied%', 'Un client ne lit jamais une marge');
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_intl_save(''country'', %L::jsonb)', jsonb_build_object('code', 'USA', 'name', 'x')));
  perform tests.check(e like '%Code pays invalide%', 'Code pays invalide refusé');
  perform public.admin_intl_save('city', jsonb_build_object('id', rabat, 'note', 'Tarif en attente de Yóbbal'));
  perform tests.check((select note from public.intl_cities where id = rabat) = 'Tarif en attente de Yóbbal', 'Note interne modifiable par l''admin');
  perform tests.as_system();

  -- 6. Non-régression France et Canada (prix inchangés)
  perform tests.check((ezial_private.intl_quote(paris, 800)->>'priceDisplay')::numeric = 13 and (ezial_private.intl_quote(paris, 3000)->>'priceDisplay')::numeric = 37, 'France : 13 € jusqu''à 1 kg, 37 € pour 3 kg (inchangé)');
  update public.intl_fx_rates set manual_xof_per_unit = 470 where currency = 'CAD';
  perform tests.check((ezial_private.intl_quote(montreal, 500)->>'priceXof')::int = 16 * 470 + 1500, 'Canada : 16 CAD/kg + 1 500 FCFA (inchangé)');
  perform tests.check(cardinality(ezial_private.intl_city_missing(montreal)) >= 1 and 'point de retrait validé (avec adresse)' = any(ezial_private.intl_city_missing(montreal)),
    'Canada : toujours non proposé tant que les points ne sont pas validés');
  update public.intl_fx_rates set manual_xof_per_unit = null where currency in ('CAD', 'USD');
  update public.intl_cities set enabled = false where country_code = 'US'; update public.intl_countries set enabled = false where code = 'US';
end $$;

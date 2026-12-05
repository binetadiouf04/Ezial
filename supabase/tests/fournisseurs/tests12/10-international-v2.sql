-- EZIAL INTERNATIONAL v2 : poids estimés, tarif au poids (France 13 € minimum, Canada CAD + 1 500 FCFA), taux de change,
-- éligibilité par pays, paramètres enregistrés par commande, budget de groupage, conditions GP, simulateur, alertes, droits.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches; delete from public.admin_alerts;
delete from public.intl_pickup_points where name like '%(test)%';
delete from public.intl_product_weights; delete from public.intl_product_rules;
update public.intl_cities set enabled = false; update public.intl_countries set enabled = false; update public.intl_pickup_points set enabled = false;
update public.international_settings set enabled = false;
update public.intl_fx_rates set manual_xof_per_unit = null, xof_per_unit = null, fetched_at = null where currency = 'CAD';
update public.card_payment_settings set enabled = false, api_ready = true, api_environment = 'test', api_checked_at = now(), fee_percent = 2.75;
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', descriptive_attributes = '{"Type de vêtement": ["Robe longue"]}' where id = '00000000-0000-4000-8000-0000000000e1';
update public.products set category = 'sacs', subcategory = 'sacs-a-main' where id = '00000000-0000-4000-8000-0000000000e2';
-- Depuis international-7-exclusions-france.sql, les sacs sont exclus vers la France : ce scénario garde son sac grâce à
-- une exception produit (Admin), prioritaire sur les règles de catégorie et de caractéristique.
do $$ begin
  if to_regclass('public.intl_attribute_rules') is not null then
    delete from public.intl_product_rules where product_id = '00000000-0000-4000-8000-0000000000e2' and country_code = 'FR';
    insert into public.intl_product_rules (product_id, country_code, eligible) values ('00000000-0000-4000-8000-0000000000e2', 'FR', true);
  end if;
end $$;
update public.products set category = 'vetements', subcategory = 'homme', name = 'Chemise' where id = '00000000-0000-4000-8000-0000000000e3';
update public.products set category = 'beaute', subcategory = 'skincare', descriptive_attributes = '{"Type de produit": ["Crème"]}' where id = '00000000-0000-4000-8000-0000000000e4';
update public.product_variants set attributes = '{"Volume": "100 ml"}' where id = '00000000-0000-4000-8000-0000000000f5';
update public.products set category = 'parfums', subcategory = 'parfums-femme', name = 'Parfum test' where id = '00000000-0000-4000-8000-0000000000e9';
update public.product_variants set attributes = '{"Volume": "50 ml"}' where id = '00000000-0000-4000-8000-0000000000f9';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  e2 uuid := '00000000-0000-4000-8000-0000000000e2'; f2 uuid := '00000000-0000-4000-8000-0000000000f2';
  e3 uuid := '00000000-0000-4000-8000-0000000000e3'; f3 uuid := '00000000-0000-4000-8000-0000000000f3'; f4 uuid := '00000000-0000-4000-8000-0000000000f4';
  e4 uuid := '00000000-0000-4000-8000-0000000000e4'; f5 uuid := '00000000-0000-4000-8000-0000000000f5';
  e9 uuid := '00000000-0000-4000-8000-0000000000e9'; f9 uuid := '00000000-0000-4000-8000-0000000000f9';
  paris uuid; montreal uuid; pt uuid; ptm uuid; q jsonb; r jsonb; s public.international_shipments; o public.orders; e text; oid uuid; oid2 uuid; b jsonb; batch uuid;
  bud jsonb; sim jsonb; items jsonb; base jsonb; yobbal uuid;
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into montreal from public.intl_cities where country_code = 'CA' and name = 'Montréal';
  select id into yobbal from public.intl_partners where name = 'Yóbbal GP';
  items := jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1), jsonb_build_object('productId', e2, 'variantId', f2, 'quantity', 2));
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+33612345678', 'items', items);

  -- 1. Tarif France : exemples du cahier des charges (minimum 1 kg, 12 €/kg + 1 €)
  perform tests.check((ezial_private.intl_quote(paris, 300)->>'priceDisplay')::numeric = 13 and (ezial_private.intl_quote(paris, 1000)->>'priceDisplay')::numeric = 13
    and (ezial_private.intl_quote(paris, 1250)->>'priceDisplay')::numeric = 16 and (ezial_private.intl_quote(paris, 1500)->>'priceDisplay')::numeric = 19
    and (ezial_private.intl_quote(paris, 2000)->>'priceDisplay')::numeric = 25 and (ezial_private.intl_quote(paris, 2500)->>'priceDisplay')::numeric = 31
    and (ezial_private.intl_quote(paris, 3000)->>'priceDisplay')::numeric = 37, 'France : 300 g à 1 kg = 13 € ; 1,25 kg = 16 € ; 1,5 kg = 19 € ; 2 kg = 25 € ; 2,5 kg = 31 € ; 3 kg = 37 €');
  perform tests.check((ezial_private.intl_quote(paris, 500)->>'priceXof')::int = 8527, 'France : 13 € = 8 527 FCFA (parité 655,957), sans frais de 1 500 FCFA');

  -- 2. Canada : aucun prix sans taux ; taux automatique récent ou saisi ; formule CAD + 1 500 FCFA
  perform tests.check(ezial_private.intl_quote(montreal, 500) is null, 'Canada : aucun prix tant qu''aucun taux CAD valable n''existe (pas de taux codé en dur)');
  perform public.intl_fx_record('CAD', 470, 'BCE (test)');
  update public.intl_fx_rates set fetched_at = now() - interval '8 days' where currency = 'CAD';
  perform tests.check(ezial_private.intl_quote(montreal, 500) is null, 'Taux automatique de plus de 7 jours : ignoré');
  perform public.intl_fx_record('CAD', 470, 'BCE (test)');
  perform tests.check((ezial_private.intl_quote(montreal, 500)->>'priceXof')::int = 16 * 470 + 1500 and (ezial_private.intl_quote(montreal, 1450)->>'priceXof')::int = round(1.45 * 16 * 470)::int + 1500,
    'Canada Montréal : max(1 kg, poids) × 16 CAD × taux + 1 500 FCFA');
  perform tests.check((ezial_private.intl_quote((select id from public.intl_cities where name = 'Toronto'), 500)->>'priceXof')::int = 22 * 470 + 1500, 'Canada Toronto : 22 CAD/kg');
  perform public.intl_fx_record('EUR', 999, 'tentative');
  perform tests.check(ezial_private.intl_fx('EUR') = 655.957, 'Parité EUR jamais modifiée par une mise à jour automatique');

  -- 3. Poids estimés (priorités) et poids du panier
  perform tests.check((ezial_private.intl_item_weight(e1, f1)->>'weightG')::int = 400 and ezial_private.intl_item_weight(e1, f1)->>'source' = 'standard', 'Robe longue : 400 g (caractéristique « Type de vêtement »)');
  perform tests.check((ezial_private.intl_item_weight(e2, f2)->>'weightG')::int = 500, 'Sac à main : 500 g (catégorie)');
  perform tests.check((ezial_private.intl_item_weight(e3, f3)->>'weightG')::int = 220, 'Chemise : 220 g (nom)');
  perform tests.check((ezial_private.intl_item_weight(e9, f9)->>'weightG')::int = 220 and ezial_private.intl_item_weight(e9, f9)->>'source' = 'volume', 'Parfum 50 ml : 220 g (contenance de la variante, flacon compris)');
  perform tests.check((ezial_private.intl_item_weight(e4, f5)->>'weightG')::int = 220, 'Crème 100 ml : 220 g (contenance, au prorata de la référence 50 ml = 110 g)');
  perform tests.as_user(admin);
  perform public.admin_intl_save('product_weight', jsonb_build_object('productId', e3, 'variantId', f4, 'weightG', 900));
  perform tests.as_system();
  perform tests.check((ezial_private.intl_item_weight(e3, f4)->>'weightG')::int = 900 and ezial_private.intl_item_weight(e3, f4)->>'source' = 'real'
    and (ezial_private.intl_item_weight(e3, f3)->>'weightG')::int = 220, 'Poids réel saisi par l''admin pour une variante : prioritaire, l''autre variante inchangée');
  q := ezial_private.intl_cart_weight(items);
  perform tests.check((q->>'contentG')::int = 1400 and (q->>'packagingG')::int = 50 and (q->>'totalG')::int = 1450, 'Panier multi-articles : 400 + 2 × 500 + emballage 50 g = 1 450 g');

  -- 4. Admin : destinations ; offre testeur ; points du Canada publiés seulement après validation
  perform tests.as_user(admin);
  perform public.admin_intl_save('country', jsonb_build_object('code', 'FR', 'name', 'France', 'enabled', true, 'currency', 'EUR', 'minDays', 3, 'maxDays', 7));
  perform public.admin_intl_save('city', jsonb_build_object('id', paris, 'enabled', true));
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Point Paris (test)', 'address', 'Adresse fictive', 'phone', '+33100000000', 'enabled', true))->>'id')::uuid;
  perform public.admin_intl_save('country', jsonb_build_object('code', 'CA', 'name', 'Canada', 'enabled', true, 'currency', 'CAD', 'minDays', 3, 'maxDays', 7));
  perform public.admin_intl_save('city', jsonb_build_object('id', montreal, 'enabled', true));
  perform tests.as_user(cust);
  q := public.international_offer();
  perform tests.check((q->>'available')::boolean and (select count(*) from jsonb_array_elements(q->'countries')) = 1, 'Canada actif mais aucun point validé : seule la France est proposée');
  perform tests.as_user(admin);
  select id into ptm from public.intl_pickup_points where city_id = montreal;
  perform public.admin_intl_save('point', (select jsonb_build_object('id', id, 'name', name, 'address', address, 'postalCode', postal_code, 'phone', phone, 'enabled', true) from public.intl_pickup_points where id = ptm));
  perform tests.as_user(cust);
  q := public.international_offer();
  perform tests.check((select count(*) from jsonb_array_elements(q->'countries')) = 2
    and (select (c->'cities'->0->>'fromXof')::int from jsonb_array_elements(q->'countries') c where c->>'code' = 'FR') = 8527
    and (select c->'cities'->0->'pickupPoints'->0->>'phone' from jsonb_array_elements(q->'countries') c where c->>'code' = 'CA') = '+14187170636',
    'Point de Montréal validé : France (dès 8 527 FCFA) et Canada proposés, téléphone du point visible');

  -- 5. Devis client : poids, prix, articles non expédiables ; aucun coût interne
  q := public.international_quote(paris, items || jsonb_build_array(jsonb_build_object('productId', e4, 'variantId', f5, 'quantity', 1)));
  perform tests.check((q->>'weightG')::int = 1450 + 220 and jsonb_array_length(q->'ineligibleProductIds') = 1 and q->'ineligibleProductIds'->>0 = e4::text
    and not q ? 'internalCostXof' and not q ? 'supplierRatePerKg', 'Devis : poids recalculé, crème signalée non expédiable (sans être retirée), aucun coût interne exposé');
  perform tests.as_user(admin);
  perform public.admin_intl_save('product_rule', jsonb_build_object('productId', e4, 'country', 'CA', 'eligible', true));
  perform tests.as_user(cust);
  perform tests.check(jsonb_array_length(public.international_quote(montreal, jsonb_build_array(jsonb_build_object('productId', e4, 'variantId', f5, 'quantity', 1)))->'ineligibleProductIds') = 0
    and jsonb_array_length(public.international_quote(paris, jsonb_build_array(jsonb_build_object('productId', e4, 'variantId', f5, 'quantity', 1)))->'ineligibleProductIds') = 1,
    'Éligibilité par pays : la crème autorisée pour le Canada reste exclue pour la France');

  -- 6. Commande France : prix serveur et paramètres enregistrés
  r := public.create_international_order(base || jsonb_build_object('cityId', paris, 'pickupPointId', pt, 'recipientName', 'Awa Diop', 'recipientPhone', '+33612345678'));
  oid := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  select * into s from public.international_shipments where order_id = oid; select * into o from public.orders where id = oid;
  perform tests.check(s.fee_xof = round(round(1.45 * 12 + 1, 2) * 655.957)::int and o.delivery_fee = s.fee_xof and s.price_display = 18.40
    and o.total_amount = o.products_subtotal - o.discount_amount + s.fee_xof, 'Commande France 1,45 kg : 18,40 € inclus dans le total payé (calcul serveur)');
  perform tests.check(s.estimated_weight_g = 1450 and s.fx_xof_per_unit = 655.957 and s.currency = 'EUR' and (s.pricing->>'customerRatePerKg')::numeric = 12
    and (s.pricing->>'internalCostXof')::int = 1500 and s.partner_id = yobbal and s.parcel_code like 'EZ-%', 'Paramètres appliqués enregistrés : poids, taux, tarifs, coût interne, partenaire, identifiant de colis');
  update public.intl_cities set customer_rate_per_kg = 20 where id = paris;
  perform tests.check((select fee_xof from public.international_shipments where order_id = oid) = s.fee_xof, 'Tarif modifié ensuite : commande déjà passée inchangée');
  update public.intl_cities set customer_rate_per_kg = 12 where id = paris;

  -- 7. Commande Canada : taux utilisé conservé
  perform tests.as_user(cust);
  oid2 := (public.create_international_order(jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+15145550000',
    'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1))) || jsonb_build_object('cityId', montreal, 'pickupPointId', ptm,
    'recipientName', 'Moussa Diop', 'recipientPhone', '+15145550000'))->'order'->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select fx_xof_per_unit = 470 and currency = 'CAD' and fee_xof = 16 * 470 + 1500 and fee_eur is null from public.international_shipments where order_id = oid2),
    'Commande Canada 450 g : 1 kg minimum × 16 CAD × 470 + 1 500 FCFA, taux enregistré');

  -- 8. Groupage : budget prévisionnel (poids estimés), puis réel, conditions du partenaire
  update public.orders set payment_status = 'paid' where id = oid;
  update public.order_shops set status = 'ready' where order_id = oid;
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_intl_batch_create(array[%L, %L]::uuid[])', oid, oid2));
  perform tests.check(e like '%un seul pays%', 'Groupage refusé entre la France et le Canada');
  b := public.admin_intl_batch_create(array[oid]); batch := (b->>'id')::uuid;
  bud := (select x->'budget' from jsonb_array_elements(public.admin_intl_batches()) x where x->>'id' = batch::text);
  perform tests.check((bud->>'provisional')::boolean and (bud->>'budgetWeightG')::int = 1450 and (bud->>'forecastCost')::numeric = 17.40
    and (bud->>'forecastCostXof')::int = round(17.40 * 655.957)::int and (bud->>'internalCostXof')::int = 1500 and (bud->>'missingWeights')::int = 1,
    'Budget prévisionnel : poids estimé 1,45 kg × 12 € = 17,40 € (provisoire, 1 colis à peser)');
  perform public.admin_intl_update(array[oid], jsonb_build_object('weightGrams', 1200));
  bud := (select x->'budget' from jsonb_array_elements(public.admin_intl_batches()) x where x->>'id' = batch::text);
  perform tests.check(not (bud->>'provisional')::boolean and (bud->>'forecastCost')::numeric = 14.40
    and (bud->>'forecastMarginXof')::int = s.fee_xof - round(14.40 * 655.957)::int - 1500, 'Après pesée (1,2 kg) : 14,40 €, montant définitif, marge prévisionnelle calculée');
  perform tests.as_system();
  update public.intl_partners set billing_basis = 'per_parcel', billing_rounding = 'ceil_kg', billing_min_kg = 1 where id = yobbal;
  bud := ezial_private.intl_batch_budget(batch);
  perform tests.check((bud->>'billableKg')::numeric = 2 and (bud->>'forecastCost')::numeric = 24, 'Conditions GP « par colis, arrondi au kg supérieur » : 1,2 kg → 2 kg → 24 €');
  update public.intl_partners set billing_basis = 'cumulative', billing_rounding = 'exact', billing_min_kg = 0 where id = yobbal;
  perform tests.as_user(admin);
  -- Paiement réel au GP, écart, alerte de marge négative
  perform public.admin_intl_batch_update(batch, jsonb_build_object('paidAmount', 30, 'paymentMethod', 'Espèces', 'paymentReference', 'GP-RECU-1', 'departureDate', current_date, 'extraFeesXof', 500));
  bud := (select x->'budget' from jsonb_array_elements(public.admin_intl_batches()) x where x->>'id' = batch::text);
  perform tests.check((bud->>'paidXof')::int = round(30 * 655.957)::int and (bud->>'varianceXof')::int = round(30 * 655.957)::int + 500 - round(14.40 * 655.957)::int
    and (bud->>'actualMarginXof')::int < 0, 'Paiement réel enregistré (30 € + 500 FCFA) : écart avec la prévision et marge réelle calculés');
  perform tests.check(exists (select 1 from public.admin_alerts where payload->>'type' = 'international' and payload->>'reference' = b->>'reference'), 'Marge négative : alerte Admin');
  perform public.admin_intl_batch_update(batch, jsonb_build_object('status', 'handed_over'));
  perform tests.check((select status from public.international_shipments where order_id = oid) = 'handed_over', 'Groupage remis au GP : commandes mises à jour');
  perform public.admin_intl_update(array[oid], jsonb_build_object('incident', 'customs'));
  perform tests.as_system();
  perform tests.check(exists (select 1 from public.notifications where order_id = oid and title like '%douane%'), 'Blocage douanier : client notifié');
  perform tests.as_user(admin);
  perform public.admin_intl_batch_update(batch, jsonb_build_object('status', 'available'));
  perform tests.as_system();
  perform tests.check(exists (select 1 from public.notifications where order_id = oid and title = 'Votre commande est disponible' and body like '%+33100000000%'),
    'Disponible : adresse et téléphone du point de retrait communiqués');

  -- 9. Simulateur : exemple du cahier des charges (5 colis, 3 kg cumulés), aucune écriture
  perform tests.as_user(admin);
  sim := public.admin_intl_simulate(jsonb_build_object('mode', 'batch', 'cityId', paris, 'weightsG', jsonb_build_array(600, 600, 600, 600, 600)));
  perform tests.check((sim->>'revenueXof')::int = 5 * 8527 and (sim->>'supplierCost')::numeric = 36 and (sim->>'internalCostXof')::int = 7500
    and (sim->>'marginXof')::int = 5 * 8527 - round(36 * 655.957)::int - 7500 and (sim->>'breakEvenOrders')::int >= 1,
    'Simulateur : 5 × 13 € encaissés, 36 € au GP, 7 500 FCFA de coûts, marge ≈ 11 500 FCFA, seuil de rentabilité');
  sim := public.admin_intl_simulate(jsonb_build_object('mode', 'batch', 'cityId', paris, 'orders', 10, 'avgWeightG', 700,
    'billing', jsonb_build_object('basis', 'cumulative', 'pricing', 'tiered', 'tiers', jsonb_build_array(jsonb_build_object('fromKg', 0, 'ratePerKg', 12), jsonb_build_object('fromKg', 5, 'ratePerKg', 10)))));
  perform tests.check((sim->>'supplierCost')::numeric = 70, 'Scénario de négociation : palier dégressif 10 €/kg au-delà de 5 kg (7 kg → 70 €)');
  sim := public.admin_intl_simulate(jsonb_build_object('mode', 'order', 'cityId', paris, 'items', items));
  perform tests.check((sim->>'totalWeightG')::int = 1450 and (sim->>'revenueXof')::int = s.fee_xof, 'Simulation d''une commande : même poids et même prix que la commande réelle');
  perform tests.check((select count(*) from public.international_shipments) = 2 and (select count(*) from public.intl_batches) = 1, 'Le simulateur ne crée rien');

  -- 10. Rentabilité, frais de carte, statistiques ; droits
  r := public.admin_intl_finance(now() - interval '1 day', now() + interval '1 day');
  perform tests.check((r->>'orders')::int = 1 and (r->>'cardFeePercent')::numeric = 2.75 and (r->>'paymentFeesXof')::int = round(o.total_amount * 2.75 / 100.0)::int
    and (r->>'avgWeightGapG')::int = -250 and jsonb_array_length(r->'byPartner') = 1, 'Rentabilité : frais carte 2,75 %, écart poids réel/estimé, statistiques par partenaire');
  perform tests.as_user(cust);
  e := tests.err(format('select public.admin_intl_simulate(%L::jsonb)', jsonb_build_object('cityId', paris)));
  perform tests.check(e like '%Accès refusé%', 'Un client n''accède pas au simulateur');
  e := tests.err(format('select ezial_private.intl_batch_budget(%L)', batch));
  perform tests.check(e like '%permission denied%', 'Un client ne lit jamais un budget ni une marge');
  perform tests.check(not (public.my_international_shipment(oid) ? 'pricing') and public.my_international_shipment(oid)->'pickupPoint'->>'phone' = '+33100000000',
    'Suivi client : téléphone du point de retrait, jamais les paramètres internes');
  perform tests.as_system();
end $$;
delete from public.intl_product_rules where product_id = '00000000-0000-4000-8000-0000000000e2' and country_code = 'FR';

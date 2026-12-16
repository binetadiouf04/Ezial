-- Stock propre d'Ezial disponible le 21 décembre, alertes de disponibilité (docs/sql/stock-ezial-21-decembre.sql).
-- Boutique Un = boutique officielle. e1 « Top test » : fournisseur Dg Fashion (stock du fournisseur).
-- e9 « Parfum test » : sans fournisseur (stock propre d'Ezial).
select tests.reset();
delete from public.product_availability_alerts;
update public.products set available_from = null;
update public.payment_settings set orange_money_enabled = true where id;
do $$
declare c1 uuid := '00000000-0000-4000-8000-0000000000c1'; c2 uuid := '00000000-0000-4000-8000-0000000000c2';
  d1 uuid := '00000000-0000-4000-8000-0000000000d1'; d2 uuid := '00000000-0000-4000-8000-0000000000d2';
  a1 uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  e2 uuid := '00000000-0000-4000-8000-0000000000e2';
  e9 uuid := '00000000-0000-4000-8000-0000000000e9'; f9 uuid := '00000000-0000-4000-8000-0000000000f9';
  v_date timestamptz := '2026-12-21 00:00:00+00'; q uuid; r jsonb; e text; s text; n int; base jsonb;
begin
  perform tests.check(ezial_private.fr_day_month(v_date) = '21 décembre', 'Date affichée en heure de Dakar : 21 décembre');
  perform tests.check(ezial_private.fr_day_month('2026-12-20 23:59:00+00') = '20 décembre', 'Heure de Dakar = UTC : 23 h 59 le 20 reste le 20 décembre');

  -- Réglage : administrateur uniquement, stock propre de la boutique officielle uniquement
  perform tests.as_user(d1);
  e := tests.err(format('select public.admin_set_product_available_from(%L, %L)', e9, v_date));
  perform tests.check(e like '%réservée aux administrateurs%', 'Date : refusée au vendeur de la boutique officielle via la fonction');
  e := tests.err(format('update public.products set available_from = %L where id = %L', v_date, e9));
  perform tests.check(e like '%Seule l''équipe Ezial%', 'Date : verrou sur la colonne (vendeur refusé)');
  perform tests.as_user(a1);
  e := tests.err(format('select public.admin_set_product_available_from(%L, %L)', e1, v_date));
  perform tests.check(e like '%fourni par un fournisseur%', 'Date : refusée sur un produit fournisseur (stock disponible)');
  e := tests.err(format('select public.admin_set_product_available_from(%L, %L)', e2, v_date));
  perform tests.check(e like '%stock propre d''Ezial Boutique%', 'Date : refusée sur le produit d''une autre boutique');
  perform public.admin_set_product_available_from(e9, v_date);
  perform tests.as_system();
  perform tests.check((select available_from from public.products where id = e9) = v_date, 'Date : fixée par l''administrateur sur le stock propre d''Ezial');
  perform tests.check((select array_agg(product_id) from public.public_pending_products()) = array[e9], 'Lecture publique : seul le produit Ezial retardé est listé');

  -- Commande : produit fournisseur d'Ezial Boutique commandable maintenant
  update public.shops set latitude = 14.74282, longitude = -17.46635 where id = '00000000-0000-4000-8000-0000000000b1';
  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (c1, 14.69, -17.44, jsonb_build_array(jsonb_build_object('lat', 14.7167, 'lng', -17.45)), false, '[]'::jsonb, 4000, ezial_private.delivery_fee_for_meters(4000))
  returning id into q;
  base := jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money');
  perform tests.as_user(c1);
  r := public.create_order(base || jsonb_build_object('deliveryQuoteId', q, 'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1))));
  perform tests.as_system();
  perform tests.check((r->'order'->>'id') is not null and (select stock from public.product_variants where id = f1) = 9,
    'Produit fournisseur vendu par Ezial Boutique : commandé maintenant, stock réservé');

  -- Produit Ezial retardé : refusé avant la date, stock intact
  perform tests.as_user(c1);
  e := tests.err(format('select public.create_order(%L::jsonb)', base || jsonb_build_object('items', jsonb_build_array(jsonb_build_object('productId', e9, 'variantId', f9, 'quantity', 1)))));
  perform tests.as_system();
  perform tests.check(e like '%« Parfum test » sera disponible le 21 décembre%', 'Produit Ezial retardé : commande refusée avec la date');
  perform tests.check((select stock from public.product_variants where id = f9) = 10 and (select count(*) from public.orders) = 1, 'Produit retardé : aucune commande créée, stock intact');

  -- Alertes : inscription sans commande, unicité, droits
  perform tests.as_user(c1);
  s := public.subscribe_availability_alert(e9);
  perform tests.check(s = 'subscribed', 'Alerte : inscription enregistrée');
  s := public.subscribe_availability_alert(e9);
  perform tests.check(s = 'already', 'Alerte : déjà inscrit (« Alerte activée »), aucune ligne en double');
  e := tests.err(format('insert into public.product_availability_alerts (user_id, product_id) values (%L, %L)', c1, e9));
  perform tests.check(e like '%duplicate%' or e like '%product_availability_alerts_once%', 'Alerte : unicité client × produit imposée par la base');
  s := public.subscribe_availability_alert(e1);
  perform tests.check(s = 'available', 'Alerte : produit déjà disponible, rien enregistré');
  perform tests.check((select count(*) from public.product_availability_alerts) = 1, 'Un client ne voit que ses alertes');
  perform tests.as_user(c2);
  s := public.subscribe_availability_alert(e9);
  perform tests.check((select count(*) from public.product_availability_alerts) = 1, 'Un autre client ne voit pas les alertes des autres');
  perform tests.as_user(null);
  e := tests.err(format('select public.subscribe_availability_alert(%L)', e9));
  perform tests.check(e like '%Connectez-vous%', 'Alerte : connexion demandée');
  perform tests.as_system();
  perform tests.check((select count(*) from public.product_availability_alerts) = 2 and (select count(*) from public.orders) = 1,
    'Alertes : 2 clients inscrits, aucune commande ni paiement créés');
  perform tests.check(not has_function_privilege('authenticated', 'public.notify_availability_alerts(uuid)', 'execute'),
    'Envoi des notifications : réservé au serveur');

  -- Avant la date : aucune notification
  n := public.notify_availability_alerts();
  perform tests.check(n = 0 and not exists (select 1 from public.notifications where type = 'product_available'), 'Avant la date : aucune notification');

  -- Date atteinte (simulée) mais stock 0 : aucune notification
  update public.product_variants set stock = 0 where product_id = e9;
  update public.products set available_from = now() - interval '1 minute' where id = e9;
  n := public.notify_availability_alerts();
  perform tests.check(n = 0 and not exists (select 1 from public.notifications where type = 'product_available'), 'Date atteinte mais stock 0 : aucune notification');

  -- Réapprovisionnement : notification immédiate, une seule par client, lien vers la fiche
  update public.product_variants set stock = 5 where product_id = e9;
  perform tests.check((select count(*) from public.notifications where type = 'product_available') = 2
    and (select count(*) from public.notifications where type = 'product_available' and user_id = c1) = 1, 'Disponible : une notification par client');
  perform tests.check((select bool_and(url = '/produit/parfum-test') from public.notifications where type = 'product_available'), 'Notification : ouvre la fiche produit');
  perform tests.check(not exists (select 1 from public.product_availability_alerts where notified_at is null), 'Alertes marquées envoyées');
  n := public.notify_availability_alerts();
  update public.product_variants set stock = 0 where product_id = e9;
  update public.product_variants set stock = 6 where product_id = e9;
  perform tests.check(n = 0 and (select count(*) from public.notifications where type = 'product_available') = 2, 'Passages suivants : jamais de seconde notification');

  -- Après la date : commande normale
  insert into public.delivery_route_quotes (user_id, client_lat, client_lng, pickup_points, uses_hub, stops, total_meters, fee_fcfa)
  values (c1, 14.69, -17.44, jsonb_build_array(jsonb_build_object('lat', 14.74282, 'lng', -17.46635)), false, '[]'::jsonb, 4000, ezial_private.delivery_fee_for_meters(4000))
  returning id into q;
  perform tests.as_user(c1);
  r := public.create_order(base || jsonb_build_object('deliveryQuoteId', q, 'items', jsonb_build_array(jsonb_build_object('productId', e9, 'variantId', f9, 'quantity', 1))));
  perform tests.as_system();
  perform tests.check((r->'order'->>'id') is not null, 'Après la date : produit Ezial commandable normalement');
  perform tests.check(not exists (select 1 from public.public_pending_products()), 'Après la date : plus listé comme « bientôt disponible »');

  -- Statut inactif : jamais notifié
  update public.products set available_from = now() + interval '1 day' where id = e9;
  insert into public.product_availability_alerts (user_id, product_id) values (d2, e9);
  update public.products set status = 'disabled', available_from = now() - interval '1 minute' where id = e9;
  n := public.notify_availability_alerts();
  perform tests.check(n = 0, 'Produit désactivé : aucune notification');
  update public.products set status = 'active' where id = e9;
  perform tests.check((select count(*) from public.notifications where type = 'product_available' and user_id = d2) = 1, 'Remis en vente : notification envoyée');

  perform tests.check((select relrowsecurity from pg_class where oid = 'public.product_availability_alerts'::regclass), 'RLS active sur les alertes');
end $$;
select tests.reset();
delete from public.product_availability_alerts;
update public.products set available_from = null, status = 'active';

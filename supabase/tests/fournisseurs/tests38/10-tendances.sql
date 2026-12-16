-- Tendances : point de départ, interactions réelles, comptes internes exclus (docs/sql/tendances-point-de-depart.sql).
select tests.reset();
delete from public.favorites;
delete from public.product_interactions;
delete from public.payment_testers;
do $$
declare c1 uuid := '00000000-0000-4000-8000-0000000000c1'; c2 uuid := '00000000-0000-4000-8000-0000000000c2';
  d1 uuid := '00000000-0000-4000-8000-0000000000d1'; d2 uuid := '00000000-0000-4000-8000-0000000000d2';
  a1 uuid := '00000000-0000-4000-8000-0000000000a1';
  b1 uuid := '00000000-0000-4000-8000-0000000000b1'; b2 uuid := '00000000-0000-4000-8000-0000000000b2';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; e2 uuid := '00000000-0000-4000-8000-0000000000e2';
  e3 uuid := '00000000-0000-4000-8000-0000000000e3'; e4 uuid := '00000000-0000-4000-8000-0000000000e4';
  e9 uuid := '00000000-0000-4000-8000-0000000000e9';
  ok boolean; e text; v_since timestamptz; v_o uuid; v_os uuid; n int;
begin
  update public.trending_settings set trending_since = now() - interval '1 hour' where id;

  -- Historique antérieur au point de départ : conservé mais non compté.
  insert into public.favorites (user_id, product_id, created_at) values (c1, e4, now() - interval '2 days');

  -- Interactions des clients
  perform tests.as_user(c1);
  ok := public.record_product_interaction(e2, 'view');
  perform tests.check(ok, 'Vue de fiche d''un client connecté : enregistrée');
  ok := public.record_product_interaction(e2, 'view');
  perform tests.check(not ok, 'Vue répétée le même jour : une seule ligne');
  ok := public.record_product_interaction(e2, 'cart');
  perform tests.check(ok, 'Ajout au panier d''un client : enregistré');
  ok := public.record_product_interaction(e2, 'achat');
  perform tests.check(not ok, 'Type d''interaction inconnu : ignoré');
  perform tests.check((select count(*) from public.product_interactions) = 0, 'Un client ne lit pas les interactions (réservées aux administrateurs)');
  perform tests.as_user(null);
  perform tests.check(not public.record_product_interaction(e2, 'view'), 'Sans compte : rien n''est enregistré');
  perform tests.as_system();
  perform tests.as_user(null, 'anon');
  e := tests.err(format('select public.record_product_interaction(%L, ''view'')', e2));
  perform tests.as_system();
  perform tests.check(e like '%permission%', 'Visiteur anonyme : fonction non accessible');

  -- Vues internes ignorées
  perform tests.as_user(d2);
  perform tests.check(not public.record_product_interaction(e2, 'view'), 'Vendeur qui regarde son propre produit (aperçu) : ignoré');
  perform tests.as_user(a1);
  perform tests.check(not public.record_product_interaction(e2, 'view'), 'Administrateur : vue ignorée');
  perform tests.as_system();
  insert into public.payment_testers (user_id) values (c2);
  perform tests.as_user(c2);
  perform tests.check(not public.record_product_interaction(e3, 'view'), 'Testeur de paiement : vue ignorée');
  perform tests.as_system();
  delete from public.payment_testers;
  update public.products set status = 'disabled' where id = e4;
  perform tests.as_user(c2);
  perform tests.check(not public.record_product_interaction(e4, 'view'), 'Produit hors vente : vue ignorée');
  perform tests.as_system();
  update public.products set status = 'active' where id = e4;
  perform tests.check((select count(*) from public.product_interactions) = 2, 'Seules les 2 interactions réelles sont enregistrées');

  -- Favoris
  insert into public.favorites (user_id, product_id) values (c2, e9);   -- client réel
  insert into public.favorites (user_id, product_id) values (d1, e1);   -- propriétaire de la boutique
  insert into public.favorites (user_id, product_id) values (a1, e3);   -- administrateur

  -- Achats : réel, annulé, interne
  insert into public.orders (customer_id, payment_method, first_name) values (c2, 'orange_money', 'Awa') returning id into v_o;
  insert into public.order_shops (order_id, shop_id, status) values (v_o, b1, 'confirmed') returning id into v_os;
  insert into public.order_items (order_id, order_shop_id, product_id, shop_id, quantity, unit_price, line_total, product_name)
  values (v_o, v_os, e3, b1, 1, 1000, 1000, 'Chemise');
  insert into public.orders (customer_id, payment_method, first_name, status) values (c1, 'orange_money', 'Awa', 'cancelled') returning id into v_o;
  insert into public.order_shops (order_id, shop_id, status) values (v_o, b1, 'cancelled') returning id into v_os;
  insert into public.order_items (order_id, order_shop_id, product_id, shop_id, quantity, unit_price, line_total, product_name)
  values (v_o, v_os, e1, b1, 5, 1000, 5000, 'Top test');
  insert into public.orders (customer_id, payment_method, first_name) values (d2, 'orange_money', 'Awa') returning id into v_o;
  insert into public.order_shops (order_id, shop_id, status) values (v_o, b2, 'confirmed') returning id into v_os;
  insert into public.order_items (order_id, order_shop_id, product_id, shop_id, quantity, unit_price, line_total, product_name)
  values (v_o, v_os, e2, b2, 5, 1000, 5000, 'Top test');

  -- Classement : achat réel (3) > favori réel (2) > panier + vue (1,5)
  perform tests.check((select array_agg(product_id order by popularity_rank) from public.product_popularity()) = array[e3, e9, e2],
    'Classement : achat réel, puis favori réel, puis panier et vue ; internes, annulés et antérieurs exclus');
  perform tests.check(not exists (select 1 from public.product_popularity() where product_id in (e1, e4)),
    'Favori du propriétaire, commande annulée et favori antérieur au point de départ : non comptés');

  -- Nouveau départ : réservé aux administrateurs, historique conservé
  perform tests.as_user(c1);
  e := tests.err('select public.admin_reset_trending()');
  perform tests.check(e like '%réservée aux administrateurs%', 'Nouveau départ : refusé à un client');
  -- (tout le test tient dans une transaction : on vieillit les interactions d'une minute)
  perform tests.as_system();
  update public.product_interactions set created_at = created_at - interval '1 minute';
  update public.favorites set created_at = created_at - interval '1 minute';
  update public.order_items set created_at = created_at - interval '1 minute';
  perform tests.as_user(a1);
  v_since := public.admin_reset_trending();
  perform tests.as_system();
  perform tests.check(v_since is not null and (select trending_since from public.trending_settings where id) = v_since, 'Nouveau départ : point de départ enregistré');
  perform tests.check(not exists (select 1 from public.product_popularity()), 'Après le nouveau départ : classement vide');
  perform tests.check((select count(*) from public.product_interactions) = 2 and (select count(*) from public.favorites) = 4
    and (select count(*) from public.order_items) = 3, 'Après le nouveau départ : historique conservé');
  update public.product_interactions set created_at = now() + interval '1 second', day = day where kind = 'cart';
  perform tests.check((select array_agg(product_id) from public.product_popularity()) = array[e2], 'Une interaction postérieure au nouveau départ compte à nouveau');

  -- Règles d'accès
  perform tests.check((select relrowsecurity from pg_class where oid = 'public.product_interactions'::regclass)
    and (select relrowsecurity from pg_class where oid = 'public.trending_settings'::regclass), 'RLS active sur les nouvelles tables');
  perform tests.check(not has_function_privilege('anon', 'public.record_product_interaction(uuid,text)', 'execute')
    and has_function_privilege('anon', 'public.product_popularity()', 'execute'), 'Droits : enregistrement réservé aux clients connectés, classement public');
end $$;
select tests.reset();
delete from public.favorites;
delete from public.product_interactions;

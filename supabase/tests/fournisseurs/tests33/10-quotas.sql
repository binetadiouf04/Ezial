-- Quotas de produits publiés : Free 15, Ezial Plus 45 (docs/sql/quotas-produits-15-45.sql). Un brouillon passe toujours.
select tests.reset();
delete from public.products where name like 'Q33 %';
create temp table q33_prod as select id, status from public.products;
create temp table q33_sub as select * from public.seller_subscriptions;
do $$
declare shop uuid := '00000000-0000-4000-8000-0000000000b2'; official uuid := '00000000-0000-4000-8000-0000000000b1';
  owner uuid := '00000000-0000-4000-8000-0000000000d2';
  base int; e text; v_draft uuid; ids uuid[]; i int; r jsonb; n int;
begin
  -- Boutique Free : on part de 0 produit publié pour ce test.
  update public.seller_subscriptions set plan = 'free', pro_until = null where shop_id = shop;
  update public.products set status = 'disabled' where shop_id = shop and status = 'active' and name not like 'Q33 %';
  select count(*) into base from public.products where shop_id = shop and status = 'disabled' and name not like 'Q33 %';

  for i in 1..15 loop
    insert into public.products (shop_id, name, status) values (shop, 'Q33 free ' || i, 'active');
  end loop;
  perform tests.check((select count(*) from public.products where shop_id = shop and status = 'active') = 15, 'Free : 15 produits publiés acceptés');
  e := tests.err(format('insert into public.products (shop_id, name, status) values (%L, ''Q33 free 16'', ''active'')', shop));
  perform tests.check(e like '%Limite de 15 produits publiés atteinte%brouillon%', 'Free : 16e publication refusée, le message propose le brouillon');

  insert into public.products (shop_id, name, status) values (shop, 'Q33 brouillon 1', 'draft') returning id into v_draft;
  insert into public.products (shop_id, name, status) values (shop, 'Q33 brouillon 2', 'draft');
  perform tests.check((select count(*) from public.products where shop_id = shop and name like 'Q33 brouillon%' and status = 'draft') = 2,
    'Quota atteint : les brouillons s''enregistrent toujours');
  update public.products set name = 'Q33 brouillon 1 modifié' where id = v_draft;
  perform tests.check((select name from public.products where id = v_draft) = 'Q33 brouillon 1 modifié', 'Quota atteint : un brouillon se modifie toujours');
  e := tests.err(format('update public.products set status = ''active'' where id = %L', v_draft));
  perform tests.check(e like '%Limite de 15 produits publiés%', 'Quota atteint : publier un brouillon est refusé');
  perform tests.check((select status from public.products where id = v_draft) = 'draft', 'Publication refusée : le brouillon reste enregistré');
  insert into public.products (shop_id, name, status) values (shop, 'Q33 hors ligne', 'disabled');
  perform tests.check(true, 'Quota atteint : un produit hors ligne s''enregistre');
  update public.products set name = 'Q33 free 1 renommé' where shop_id = shop and name = 'Q33 free 1';
  perform tests.check(exists (select 1 from public.products where name = 'Q33 free 1 renommé' and status = 'active'), 'Quota atteint : un produit déjà publié se modifie');

  -- Ezial Plus : 45
  update public.seller_subscriptions set plan = 'pro', pro_until = now() + interval '30 days' where shop_id = shop;
  for i in 16..45 loop
    insert into public.products (shop_id, name, status) values (shop, 'Q33 free ' || i, 'active');
  end loop;
  perform tests.check((select count(*) from public.products where shop_id = shop and status = 'active') = 45, 'Ezial Plus : 45 produits publiés acceptés');
  e := tests.err(format('insert into public.products (shop_id, name, status) values (%L, ''Q33 plus 46'', ''active'')', shop));
  perform tests.check(e like '%Limite de 45 produits publiés atteinte%', 'Ezial Plus : 46e publication refusée');
  e := tests.err(format('update public.products set status = ''active'' where id = %L', v_draft));
  perform tests.check(e like '%Limite de 45%', 'Ezial Plus : brouillon non publiable au-delà de 45');

  -- Boutique officielle : sans limite
  for i in 1..46 loop
    insert into public.products (shop_id, name, status) values (official, 'Q33 officiel ' || i, 'active');
  end loop;
  perform tests.check(true, 'Boutique officielle : aucune limite (46 publications de plus acceptées)');

  -- Choix des produits en ligne (choose_published_products) : 15 en Free, 45 en Ezial Plus
  update public.seller_subscriptions set plan = 'free', pro_until = null where shop_id = shop;
  select array_agg(id order by name) into ids from (select id, name from public.products where shop_id = shop and name like 'Q33 free %' order by name limit 16) x;
  perform tests.as_user(owner);
  e := tests.err(format('select public.choose_published_products(%L::uuid[])', ids));
  perform tests.as_system();
  perform tests.check(e like '%15 produits publiés au maximum%', 'Sélection Free : 16 produits refusés');
  perform tests.as_user(owner);
  r := public.choose_published_products(ids[1:15]);
  perform tests.as_system();
  perform tests.check((r->>'published')::int = 15 and (select count(*) from public.products where shop_id = shop and status = 'active') = 15,
    'Sélection Free : 15 produits en ligne, les autres hors ligne');

  -- Fin d'Ezial Plus : retour à 15 produits publiés (dépublication, rien supprimé)
  update public.seller_subscriptions set plan = 'pro', pro_until = now() + interval '30 days', downgraded_at = null where shop_id = shop;
  update public.products set status = 'active' where shop_id = shop and name like 'Q33 free %';
  perform tests.check((select count(*) from public.products where shop_id = shop and status = 'active') = 45, 'Ezial Plus : 45 en ligne avant expiration');
  update public.seller_subscriptions set pro_until = now() - interval '1 minute' where shop_id = shop;
  perform public.process_subscription_expirations();
  perform tests.check((select count(*) from public.products where shop_id = shop and status = 'active') = 15, 'Expiration : 15 produits restent en ligne');
  perform tests.check((select count(*) from public.products where shop_id = shop and status = 'disabled' and plan_unpublished_at is not null) = 30,
    'Expiration : 30 produits mis hors ligne, rien supprimé');
  perform tests.check(exists (select 1 from public.notifications where shop_id = shop and type = 'subscription_expired' and body like '%15 produits publiés maximum%'),
    'Expiration : la notification annonce 15 produits');
end $$;
delete from public.notifications where type = 'subscription_expired';
delete from public.products where name like 'Q33 %';
update public.products p set status = o.status, plan_unpublished_at = null from q33_prod o where o.id = p.id;
update public.seller_subscriptions s set plan = o.plan, pro_until = o.pro_until, downgraded_at = o.downgraded_at, expiry_warned_at = o.expiry_warned_at from q33_sub o where o.shop_id = s.shop_id;

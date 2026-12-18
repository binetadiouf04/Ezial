-- Alerte « retour en stock » sur un produit épuisé (docs/sql/alerte-retour-en-stock.sql).
-- e1 « Top test » (variante f1), e9 « Parfum test » (variante f9), sans date de disponibilité.
select tests.reset();
delete from public.product_availability_alerts;
update public.products set available_from = null;
do $$
declare c1 uuid := '00000000-0000-4000-8000-0000000000c1'; c2 uuid := '00000000-0000-4000-8000-0000000000c2';
  e9 uuid := '00000000-0000-4000-8000-0000000000e9'; f9 uuid := '00000000-0000-4000-8000-0000000000f9';
  s text; n int; st numeric;
begin
  select stock into st from public.product_variants where id = f9;
  -- En stock : pas d'alerte
  perform tests.as_user(c1); s := public.subscribe_availability_alert(e9); perform tests.as_system();
  perform tests.check(s = 'available' and not exists (select 1 from public.product_availability_alerts), 'En stock : alerte inutile, rien enregistré');

  -- Épuisé : inscription possible, une seule fois
  update public.product_variants set stock = 0 where id = f9;
  perform tests.as_user(c1); s := public.subscribe_availability_alert(e9); perform tests.as_system();
  perform tests.check(s = 'subscribed', 'Épuisé : alerte enregistrée');
  perform tests.as_user(c1); s := public.subscribe_availability_alert(e9); perform tests.as_system();
  perform tests.check(s = 'already' and (select count(*) from public.product_availability_alerts) = 1, 'Épuisé : pas de doublon');
  perform tests.as_user(c2); s := public.subscribe_availability_alert(e9); perform tests.as_system();
  perform tests.check(s = 'subscribed', 'Épuisé : un second client peut s''inscrire');
  perform tests.check((select count(*) from public.notifications where type = 'product_available') = 0, 'Toujours épuisé : aucune notification');

  -- Retour en stock : chaque client est prévenu une fois
  update public.product_variants set stock = 5 where id = f9;
  perform tests.check((select count(*) from public.notifications where type = 'product_available' and user_id in (c1, c2)) = 2, 'Retour en stock : les 2 clients sont prévenus');
  perform tests.check(not exists (select 1 from public.product_availability_alerts where notified_at is null), 'Alertes marquées envoyées');
  update public.product_variants set stock = 0 where id = f9;
  update public.product_variants set stock = 4 where id = f9;
  perform tests.check((select count(*) from public.notifications where type = 'product_available' and user_id in (c1, c2)) = 2, 'Nouvelle rupture puis retour : pas de seconde notification');

  -- Produit épuisé puis désactivé : jamais notifié
  update public.product_variants set stock = 0 where id = f9;
  delete from public.product_availability_alerts;
  perform tests.as_user(c1); s := public.subscribe_availability_alert(e9); perform tests.as_system();
  update public.products set status = 'disabled' where id = e9;
  update public.product_variants set stock = 3 where id = f9;
  perform tests.check((select count(*) from public.notifications where type = 'product_available' and user_id = c1) = 1, 'Produit désactivé : pas de notification au retour en stock');
  update public.products set status = 'active' where id = e9;
  update public.product_variants set stock = st where id = f9;
end $$;
select tests.reset();
delete from public.product_availability_alerts;

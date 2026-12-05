-- International v5 : pages SEO « Livraison internationale ». Aucune promesse pour une destination inactive ou incomplète ;
-- produits expédiables ; textes éditables par les admins seulement ; reconstruction des pages statiques déclenchée.
select tests.reset();
delete from public.intl_shipment_events; delete from public.international_shipments; delete from public.intl_batches;
delete from public.intl_pickup_points where name like '%(test)%';
delete from public.intl_seo_pages;
drop table if exists tests.cities_avant_seo; create table tests.cities_avant_seo as select * from public.intl_cities;
update public.intl_cities set enabled = false; update public.intl_countries set enabled = false; update public.intl_pickup_points set enabled = false;
update public.international_settings set enabled = false;
update public.card_payment_settings set enabled = true, api_ready = true, api_environment = 'live', api_checked_at = now();
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
update public.products set category = 'parfums', subcategory = 'parfums-femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e2';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; e2 uuid := '00000000-0000-4000-8000-0000000000e2';
  paris uuid; montreal uuid; pt uuid; i jsonb; e text; ids uuid[];
begin
  select id into paris from public.intl_cities where country_code = 'FR' and name = 'Paris';
  select id into montreal from public.intl_cities where name = 'Montréal';

  -- 1. Offre désactivée : rien de public
  perform tests.as_user(null, 'anon');
  i := public.international_public_info();
  perform tests.check(not (i->>'enabled')::boolean and not i ? 'seo' and not i ? 'countries', 'Offre désactivée : aucune donnée publique');
  perform tests.check(cardinality(public.international_public_products(null, 12)) = 0 and cardinality(public.international_public_product_countries(e1)) = 0,
    'Offre désactivée : aucun produit annoncé comme expédiable');
  e := tests.err('select * from public.intl_seo_pages');
  perform tests.check(e like '%permission denied%', 'Textes SEO illisibles en direct (anonyme)');

  -- 2. Textes SEO préparés par l'admin avant l'ouverture
  perform tests.as_user(admin);
  perform public.admin_intl_seo_save('FR', jsonb_build_object('title', 'Livraison Dakar – France en point de retrait | Ezial',
    'description', 'Commandez sur Ezial depuis la France : les articles des boutiques de Dakar expédiés en point de retrait partenaire.',
    'faq', jsonb_build_array(jsonb_build_object('q', 'Puis-je commander depuis Lille ?', 'a', 'Seules les villes listées sur cette page sont desservies pour le moment.'),
                             jsonb_build_object('q', '', 'a', ''))));
  perform public.admin_intl_seo_save('CA', jsonb_build_object('h1', 'Acheter sur Ezial depuis le Canada'));
  perform public.admin_intl_seo_save('main', jsonb_build_object('intro', 'Texte de test de la page principale.'));
  perform tests.as_system();
  perform tests.check((select jsonb_array_length(faq) from public.intl_seo_pages where key = 'FR') = 1, 'Question vide ignorée, question complète enregistrée');
  perform tests.as_user(admin);
  e := tests.err($q$select public.admin_intl_seo_save('FR', '{"title": "Court"}'::jsonb)$q$);
  perform tests.check(e like '%Titre SEO%', 'Titre SEO hors limites refusé');
  e := tests.err($q$select public.admin_intl_seo_save('FR', '{"description": "Courte"}'::jsonb)$q$);
  perform tests.check(e like '%Meta description%', 'Meta description hors limites refusée');
  e := tests.err($q$select public.admin_intl_seo_save('FR', '{"faq": [{"q": "Question sans réponse ?", "a": ""}]}'::jsonb)$q$);
  perform tests.check(e like '%sa réponse%', 'Question sans réponse refusée');
  e := tests.err($q$select public.admin_intl_seo_save('ZZ', '{"h1": "Pays inconnu"}'::jsonb)$q$);
  perform tests.check(e like '%Page inconnue%', 'Pays non configuré refusé');
  i := public.admin_intl_seo_list();
  perform tests.check(jsonb_array_length(i->'pages') = 3 and not (i->>'enabled')::boolean
    and (select bool_and(not (c->>'published')::boolean) from jsonb_array_elements(i->'countries') c), 'Liste Admin : 3 pages, aucun pays publié');
  perform tests.as_user(cust);
  e := tests.err($q$select public.admin_intl_seo_save('FR', '{"h1": "Piratage du titre"}'::jsonb)$q$);
  perform tests.check(e not like 'aucune erreur', 'Un client ne modifie jamais les textes SEO');
  e := tests.err('select public.admin_intl_seo_list()');
  perform tests.check(e not like 'aucune erreur', 'Un client ne lit pas la liste Admin');

  -- 3. Reconstruction des pages statiques déclenchée par une modification
  perform tests.as_system();
  update ezial_private.seo_rebuild_state set catalog_changed_at = null, last_build_requested_at = now();
  perform tests.as_user(admin);
  perform public.admin_intl_seo_save('main', jsonb_build_object('intro', 'Texte de test modifié.'));
  perform tests.as_system();
  perform tests.check((select catalog_changed_at is not null from ezial_private.seo_rebuild_state), 'Texte SEO modifié : reconstruction demandée');
  update ezial_private.seo_rebuild_state set catalog_changed_at = null, last_build_requested_at = now();
  update public.intl_cities set note = note where id = paris;
  perform tests.check((select catalog_changed_at is not null from ezial_private.seo_rebuild_state), 'Ville modifiée : reconstruction demandée');

  -- 4. Offre ouverte, France complète (valeurs de test), Canada incomplet
  perform tests.as_user(admin);
  pt := (public.admin_intl_save('point', jsonb_build_object('cityId', paris, 'name', 'Point Paris (test)', 'address', 'Adresse de test', 'phone', '+33100000000', 'enabled', true))->>'id')::uuid;
  perform public.admin_intl_save('city', jsonb_build_object('id', paris, 'enabled', true, 'customerRatePerKg', 12, 'supplierRatePerKg', 8, 'minDays', 3, 'maxDays', 7));
  perform public.admin_intl_save('country', jsonb_build_object('code', 'FR', 'name', 'France', 'enabled', true, 'currency', 'EUR', 'minDays', 3, 'maxDays', 7));
  perform public.admin_intl_save('city', jsonb_build_object('id', montreal, 'enabled', true));
  perform public.admin_intl_save('country', jsonb_build_object('code', 'CA', 'name', 'Canada', 'enabled', true, 'currency', 'CAD'));
  perform tests.as_system();
  perform tests.check(cardinality(ezial_private.intl_city_missing(paris)) = 0, 'Paris complète (test)');
  update public.international_settings set enabled = true;

  perform tests.as_user(null, 'anon');
  i := public.international_public_info();
  perform tests.check((i->>'enabled')::boolean and jsonb_array_length(i->'countries') = 1 and i->'countries'->0->>'code' = 'FR', 'Seule la France (complète) est publiée');
  perform tests.check(i->'seo' ? 'FR' and i->'seo' ? 'main' and not i->'seo' ? 'CA', 'Textes SEO publiés pour la France et la page principale, jamais pour le Canada incomplet');
  perform tests.check(i->'seo'->'FR'->>'title' like 'Livraison Dakar%' and not (i->'seo'->'FR') ? 'updatedBy', 'Texte SEO France publié, sans donnée interne');
  ids := public.international_public_products('FR', 12);
  perform tests.check(e1 = any(ids) and not (e2 = any(ids)), 'Produits expédiables vers la France : vêtement oui, parfum non');
  perform tests.check(cardinality(public.international_public_products('CA', 12)) = 0, 'Canada non publié : aucun produit annoncé');
  perform tests.check(cardinality(public.international_public_products('fr', 1)) = 1, 'Code pays en minuscules accepté, limite respectée');
  perform tests.check(public.international_public_product_countries(e1) = array['FR'] and cardinality(public.international_public_product_countries(e2)) = 0,
    'Fiche produit : vêtement expédiable vers la France, parfum nulle part');

  -- 5. Hors stock, produit ou boutique inactifs : jamais annoncés
  perform tests.as_system();
  update public.product_variants set stock = 0 where product_id = e1;
  perform tests.as_user(null, 'anon');
  perform tests.check(not (e1 = any(public.international_public_products('FR', 12))), 'Produit en rupture : retiré de la sélection');
  perform tests.as_system();
  update public.product_variants set stock = 10 where product_id = e1;
  update public.products set status = 'draft' where id = e1;
  perform tests.as_user(null, 'anon');
  perform tests.check(not (e1 = any(public.international_public_products('FR', 12))) and cardinality(public.international_public_product_countries(e1)) = 0,
    'Produit inactif : jamais annoncé');
  perform tests.as_system();
  update public.products set status = 'active' where id = e1;

  -- 6. Retour aux textes automatiques
  perform tests.as_user(admin);
  i := public.admin_intl_seo_save('CA', '{}'::jsonb);
  perform tests.as_system();
  perform tests.check((i->>'reset')::boolean and not exists (select 1 from public.intl_seo_pages where key = 'CA'),
    'Champs vidés : retour aux textes générés automatiquement');

  -- 7. Offre refermée : plus rien de public
  update public.international_settings set enabled = false;
  perform tests.as_user(null, 'anon');
  perform tests.check(not (public.international_public_info()->>'enabled')::boolean and cardinality(public.international_public_products(null, 12)) = 0,
    'Offre refermée : pages et sélection retirées');
  perform tests.as_system();
  delete from public.intl_pickup_points where id = pt;
  update public.intl_cities c set enabled = false, customer_rate_per_kg = a.customer_rate_per_kg, supplier_rate_per_kg = a.supplier_rate_per_kg,
    min_days = a.min_days, max_days = a.max_days from tests.cities_avant_seo a where a.id = c.id;
  update public.intl_countries set enabled = false where code in ('FR', 'CA');
  update public.card_payment_settings set enabled = false, api_environment = 'test';
  delete from public.intl_seo_pages;
end $$;

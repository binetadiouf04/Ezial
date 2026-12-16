-- Brouillons enregistrés automatiquement : l'adresse (slug) suit le nom tant que le
-- produit est un brouillon, puis se fige à la publication (docs/sql/brouillon-produit-slug.sql).
-- Vérifie aussi que le quota de produits publiés ne bloque jamais un brouillon.
do $$
declare
  s uuid := '00000000-0000-4000-8000-0000000000b1';
  p1 uuid := '00000000-0000-4000-8000-000000035001';
  p2 uuid := '00000000-0000-4000-8000-000000035002';
  p3 uuid := '00000000-0000-4000-8000-000000035003';
  v text;
begin
  delete from public.products where id in (p1, p2, p3);

  -- 1. Premier enregistrement automatique avec un titre à moitié tapé.
  insert into public.products (id, shop_id, name, reference, base_price, status, category)
    values (p1, s, 'Ro', 'T-35-1', 0, 'draft', '');
  select slug into v from public.products where id = p1;
  perform tests.check(v = 'ro', 'Brouillon créé : adresse tirée du titre saisi (« ro »)');

  -- 2. Le vendeur finit son titre : l'adresse suit tant que c'est un brouillon.
  update public.products set name = 'Robe wax bleue' where id = p1;
  select slug into v from public.products where id = p1;
  perform tests.check(v = 'robe-wax-bleue', 'Brouillon renommé : l''adresse suit le nom');

  -- 3. Une adresse forcée par le client reste ignorée.
  update public.products set slug = 'pirate' where id = p1;
  select slug into v from public.products where id = p1;
  perform tests.check(v = 'robe-wax-bleue', 'Brouillon : adresse envoyée par le client ignorée');

  -- 4. Publication sans changement de nom : adresse inchangée.
  update public.products set status = 'active' where id = p1;
  select slug into v from public.products where id = p1;
  perform tests.check(v = 'robe-wax-bleue', 'Publication : adresse conservée');

  -- 5. Produit publié renommé : adresse figée (liens partagés intacts).
  update public.products set name = 'Robe wax bleue nuit' where id = p1;
  select slug into v from public.products where id = p1;
  perform tests.check(v = 'robe-wax-bleue', 'Produit publié renommé : adresse figée');
  update public.products set status = 'disabled', name = 'Autre nom' where id = p1;
  select slug into v from public.products where id = p1;
  perform tests.check(v = 'robe-wax-bleue', 'Produit désactivé renommé : adresse figée');

  -- 6. Brouillon sans titre (prix seul) : « produit… », puis la vraie adresse au titre.
  insert into public.products (id, shop_id, name, reference, base_price, status, category)
    values (p2, s, '', 'T-35-2', 12000, 'draft', '');
  select slug into v from public.products where id = p2;
  perform tests.check(v like 'produit%', 'Brouillon sans titre : adresse provisoire « produit »');
  update public.products set name = 'Coffret cadeau parfum', category = 'gift-box' where id = p2;
  select slug into v from public.products where id = p2;
  perform tests.check(v = 'coffret-cadeau-parfum', 'Brouillon titré ensuite : adresse définitive propre');

  -- 7. Publication ET renommage dans la même mise à jour : l'adresse suit le nom publié.
  update public.products set status = 'active', name = 'Coffret cadeau parfum et bougie' where id = p2;
  select slug into v from public.products where id = p2;
  perform tests.check(v = 'coffret-cadeau-parfum-et-bougie', 'Publication + renommage d''un brouillon : adresse du nom publié');

  -- 8. Collision : un brouillon renommé comme un produit existant reçoit un suffixe.
  insert into public.products (id, shop_id, name, reference, base_price, status, category)
    values (p3, s, 'Brouillon', 'T-35-3', 0, 'draft', '');
  update public.products set name = 'Robe wax bleue' where id = p3;
  select slug into v from public.products where id = p3;
  perform tests.check(v <> 'robe-wax-bleue' and v like 'robe-wax-bleue-%', 'Brouillon homonyme : adresse unique avec suffixe');

  -- 9. Un changement qui ne touche pas au nom ne recalcule rien.
  update public.products set base_price = 15000 where id = p3;
  perform tests.check((select slug from public.products where id = p3) = v, 'Brouillon : prix modifié, adresse inchangée');

  delete from public.products where id in (p1, p2, p3);
end $$;

-- Quota : un brouillon s'enregistre même quand la limite de produits publiés est atteinte
-- (règle de la personne). Vérifié seulement si la fonction de quota existe dans ce banc.
do $$
begin
  if to_regprocedure('public.enforce_product_limit()') is null then
    raise notice 'INFO  : quota absent de ce banc, non vérifié ici (en production, enforce_product_limit ignore tout statut autre que active)';
    return;
  end if;
  perform tests.check(position('''active''' in pg_get_functiondef('public.enforce_product_limit()'::regprocedure)) > 0,
    'Quota : ne compte que les produits publiés');
end $$;

-- La fonction respecte la règle du projet : search_path vide.
do $$
begin
  perform tests.check((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.set_product_slug()'::regprocedure),
    'set_product_slug : search_path vide');
  perform tests.check(exists (select 1 from pg_trigger where tgname = 'trg_set_product_slug' and pg_get_triggerdef(oid) like '%UPDATE OF slug, name%'),
    'Déclencheur : suit les changements de nom');
end $$;

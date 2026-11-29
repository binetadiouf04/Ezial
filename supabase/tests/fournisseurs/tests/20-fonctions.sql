-- FONCTIONS : liste de choix, création rapide, rattachement, prix fournisseur, vue produit, vues administration
do $$
declare own uuid := '00000000-0000-4000-8000-0000000000d1'; other uuid := '00000000-0000-4000-8000-0000000000d2'; cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  e text; n integer; sid uuid; sid2 uuid; v jsonb; p3 uuid := '00000000-0000-4000-8000-0000000000e3'; p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p2 uuid := '00000000-0000-4000-8000-0000000000e2';
  v1 uuid := '00000000-0000-4000-8000-0000000000f3'; v2 uuid := '00000000-0000-4000-8000-0000000000f4';
begin
  -- supplier_choices : id et nom seulement ; refusé aux autres
  perform tests.as_user(own); select count(*) into n from public.supplier_choices(); perform tests.check(n = 2, 'Liste de choix : la boutique officielle voit les 2 fournisseurs actifs'); perform tests.as_system();
  perform tests.as_user(other); e := tests.err('select * from public.supplier_choices()'); perform tests.check(e like '%Accès refusé%', 'Liste de choix : refusée à un vendeur non officiel'); perform tests.as_system();
  perform tests.as_user(cust); e := tests.err('select * from public.supplier_choices()'); perform tests.check(e like '%Accès refusé%', 'Liste de choix : refusée à un client'); perform tests.as_system();
  perform tests.as_user(null, 'anon'); e := tests.err('select * from public.supplier_choices()'); perform tests.check(e like '%permission denied%', 'Liste de choix : refusée à anon'); perform tests.as_system();
  perform tests.check((select count(*) from information_schema.columns where table_name = 'supplier_choices') = 0 and pg_get_function_result('public.supplier_choices()'::regprocedure) = 'TABLE(id uuid, name text)', 'Liste de choix : ne renvoie que id et nom (aucune coordonnée)');
  -- Création rapide : sans doublon, nom invalide refusé
  perform tests.as_user(own);
  sid := public.create_supplier_stub('Nouveau Grossiste'); sid2 := public.create_supplier_stub('  nouveau grossiste ');
  perform tests.check(sid = sid2, 'Création rapide : le même nom (casse et espaces ignorés) renvoie la même fiche, pas de doublon');
  e := tests.err('select public.create_supplier_stub(''Appelez 771234567890'')'); perform tests.check(e like '%Nom de fournisseur invalide%', 'Création rapide : un nom avec téléphone est refusé');
  perform tests.as_system();
  perform tests.as_user(other); e := tests.err('select public.create_supplier_stub(''Intrus'')'); perform tests.check(e like '%Accès refusé%', 'Création rapide : refusée à un vendeur non officiel'); perform tests.as_system();
  -- Rattachement : synchronise le nom texte affiché aux clients
  perform tests.as_user(own); perform public.set_product_supplier(p3, sid); perform tests.as_system();
  perform tests.check((select supplier_id from public.product_suppliers where product_id = p3) = sid and (select supplier from public.product_suppliers where product_id = p3) = 'Nouveau Grossiste', 'Rattachement : produit relié à la fiche, nom public resynchronisé');
  perform tests.check((select supplier from public.public_product_suppliers(array[p3])) = 'Nouveau Grossiste', 'Clients : public_product_suppliers affiche le nouveau nom, seulement le nom');
  perform tests.as_user(other); e := tests.err(format('select public.set_product_supplier(%L, %L)', p2, sid)); perform tests.check(e like '%Accès refusé%', 'Rattachement : refusé à un vendeur non officiel'); perform tests.as_system();
  update public.suppliers set is_active = false where id = sid; perform tests.as_user(own);
  e := tests.err(format('select public.set_product_supplier(%L, %L)', p1, sid)); perform tests.check(e like '%désactivé%', 'Rattachement : refusé vers un fournisseur désactivé'); perform tests.as_system(); update public.suppliers set is_active = true where id = sid;
  -- Le nom texte modifié à la main par le propriétaire retire le rattachement (à refaire) ; supplier_id non modifiable par lui
  perform tests.as_user(own);
  update public.product_suppliers set supplier = 'Autre Nom' where product_id = p3; perform tests.as_system();
  perform tests.check((select supplier_id from public.product_suppliers where product_id = p3) is null, 'Nom texte changé à la main : le rattachement est retiré');
  perform tests.as_user(own); update public.product_suppliers set supplier_id = sid where product_id = p3; perform tests.as_system();
  perform tests.check((select supplier_id from public.product_suppliers where product_id = p3) is null, 'Le propriétaire ne peut pas poser supplier_id lui-même');
  perform tests.as_user(own); perform public.set_product_supplier(p3, sid); perform tests.as_system();
  -- Prix fournisseur
  perform tests.as_user(own);
  perform public.set_product_supplier_cost(p3, null, 10000); perform public.set_product_supplier_cost(p3, v1, 9000);
  v := public.get_product_supplier_costs(p3); perform tests.as_system();
  perform tests.check((v->>'productCost')::int = 10000 and (v->>'salePrice')::int = 15000 and v->>'supplierName' = 'Nouveau Grossiste', 'Prix fournisseur : produit 10 000, vente 15 000 (marge brute 5 000 calculable)');
  perform tests.check((select (x->>'cost')::int from jsonb_array_elements(v->'variants') x where (x->>'variantId')::uuid = v1) = 9000 and (select x->>'cost' from jsonb_array_elements(v->'variants') x where (x->>'variantId')::uuid = v2) is null, 'Prix fournisseur par variante : M 9 000, L sans prix propre');
  perform tests.as_user(own); e := tests.err(format('select public.set_product_supplier_cost(%L, null, 0)', p3)); perform tests.check(e like '%supérieur à 0%', 'Prix fournisseur : 0 refusé');
  e := tests.err(format('select public.set_product_supplier_cost(%L, %L, 5)', p1, v1)); perform tests.check(e like '%Variante introuvable%', 'Prix fournisseur : variante d''un autre produit refusée'); perform tests.as_system();
  perform tests.as_user(other); e := tests.err(format('select public.get_product_supplier_costs(%L)', p3)); perform tests.check(e like '%Accès refusé%', 'Vue produit : refusée à un vendeur non officiel');
  e := tests.err(format('select public.set_product_supplier_cost(%L, null, 1)', p2)); perform tests.check(e like '%Accès refusé%', 'Prix fournisseur : écriture refusée à un vendeur non officiel'); perform tests.as_system();
  perform tests.as_user(cust); e := tests.err(format('select public.get_product_supplier_costs(%L)', p3)); perform tests.check(e like '%Accès refusé%', 'Vue produit : refusée à un client'); perform tests.as_system();
  perform tests.as_user(null, 'anon'); e := tests.err(format('select public.get_product_supplier_costs(%L)', p3)); perform tests.check(e like '%permission denied%', 'Vue produit : refusée à anon'); perform tests.as_system();
  perform tests.as_user(own); perform public.set_product_supplier_cost(p3, v1, null); perform tests.as_system();
  perform tests.check((select count(*) from public.supplier_product_costs where variant_id = v1) = 0, 'Prix fournisseur : NULL supprime le prix de la variante');
  perform tests.as_user(own); perform public.set_product_supplier_cost(p3, v1, 9000); perform tests.as_system();
  -- Vues administration
  perform tests.as_user(admin); v := public.admin_supplier_products(sid); perform tests.as_system();
  perform tests.check(jsonb_array_length(v) = 1 and (v->0->>'margin')::int = 5000 and (v->0->>'costMissing')::boolean = false, 'Administration : produits du fournisseur avec marge brute 5 000');
  perform tests.as_user(own); e := tests.err(format('select public.admin_supplier_products(%L)', sid)); perform tests.check(e like '%Accès refusé%', 'Administration : liste des produits refusée à la boutique officielle'); perform tests.as_system();
  perform tests.as_user(admin); v := public.admin_supplier_products((select id from public.suppliers where name = 'Diwaanu wakana')); perform tests.as_system();
  perform tests.check((v->0->>'costMissing')::boolean and v->0->>'margin' is null, 'Administration : produit sans prix fournisseur signalé « prix manquant », marge inconnue (rien d''inventé)');
end $$;

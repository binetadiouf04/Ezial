-- Inventaire Ezial Boutique (docs/sql/inventaire-ezial-boutique.sql)
select tests.reset();
do $$
declare admin uuid := '00000000-0000-4000-8000-0000000000a1'; cust uuid := '00000000-0000-4000-8000-0000000000c1';
  ops uuid := '00000000-0000-4000-8000-0000000000d1';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p2 uuid := '00000000-0000-4000-8000-0000000000e2'; p9 uuid := '00000000-0000-4000-8000-0000000000e9';
  j jsonb; e text; row9 jsonb; row1 jsonb;
begin
  perform tests.as_user(admin);
  j := public.admin_inventory();
  perform tests.check(jsonb_typeof(j) = 'array' and jsonb_array_length(j) > 0, 'Inventaire : liste des produits d''Ezial Boutique');
  perform tests.check(not exists (select 1 from jsonb_array_elements(j) r where (r->>'id')::uuid = p2), 'Inventaire : seulement la boutique officielle (pas les autres boutiques)');
  select r into row1 from jsonb_array_elements(j) r where (r->>'id')::uuid = p1;
  perform tests.check(row1->>'supplier' is not null and row1 ? 'supplierCost' and row1 ? 'stock' and row1 ? 'sold' and row1 ? 'promoState', 'Inventaire : fournisseur, prix fournisseur, stock, ventes et état de promotion');

  -- Prix d'achat d'un produit sans fournisseur : saisi, modifié, effacé
  perform public.admin_set_purchase_cost(p9, 1200);
  select r into row9 from jsonb_array_elements(public.admin_inventory()) r where (r->>'id')::uuid = p9;
  perform tests.check((row9->>'ownCost')::int = 1200, 'Prix d''achat saisi et relu');
  perform public.admin_set_purchase_cost(p9, 1500);
  select r into row9 from jsonb_array_elements(public.admin_inventory()) r where (r->>'id')::uuid = p9;
  perform tests.check((row9->>'ownCost')::int = 1500, 'Prix d''achat modifié');
  e := tests.err(format('select public.admin_set_purchase_cost(%L, 0)', p9));
  perform tests.check(e like '%invalide%', 'Prix d''achat nul refusé');
  e := tests.err(format('select public.admin_set_purchase_cost(%L, 5000)', p1));
  perform tests.check(e like '%se modifie dans Fournisseurs%', 'Produit avec fournisseur : prix d''achat protégé (sert à payer le fournisseur)');
  e := tests.err(format('select public.admin_set_purchase_cost(%L, 5000)', p2));
  perform tests.check(e like '%introuvable dans Ezial Boutique%', 'Produit d''une autre boutique : refusé');
  perform public.admin_set_purchase_cost(p9, null);
  select r into row9 from jsonb_array_elements(public.admin_inventory()) r where (r->>'id')::uuid = p9;
  perform tests.check(row9->>'ownCost' is null, 'Prix d''achat effacé');

  -- Accès
  perform tests.as_user(cust);
  e := tests.err('select public.admin_inventory()'); perform tests.check(e <> '', 'Client : inventaire refusé');
  e := tests.err(format('select public.admin_set_purchase_cost(%L, 100)', p9)); perform tests.check(e <> '', 'Client : prix d''achat refusé');
  perform tests.as_user(ops);
  e := tests.err('select public.admin_inventory()'); perform tests.check(e <> '', 'Rôle opérations : inventaire refusé');
  perform tests.as_user(cust, 'anon');
  e := tests.err('select public.admin_inventory()'); perform tests.check(e <> '', 'Visiteur : inventaire refusé');
  perform tests.as_system();
  perform tests.check(not has_table_privilege('authenticated', 'public.product_purchase_costs', 'select'), 'Table des prix d''achat fermée au site (lecture par la fonction seulement)');
end $$;

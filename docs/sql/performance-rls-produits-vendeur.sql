-- 20 déc. 2026 — Modifier un produit expirait (« canceling statement due to statement timeout »).
-- Cause (prouvée par EXPLAIN ANALYZE) : les règles d'accès (RLS) des variantes, photos et produits d'une boutique
-- contenaient un sous-select sur products + shops ; Postgres y rejouait toutes les règles de ces tables (commandes,
-- livraisons, profils…) : ~1 s de planification et ~7 s d'exécution pour 8 variantes, soit le délai de 8 s des vendeurs.
-- Correctif : deux fonctions SECURITY DEFINER minimalistes (même condition : le produit / la boutique appartient à
-- l'utilisateur connecté) utilisées par les règles. Aucun droit supplémentaire n'est donné.
create or replace function public.rls_owns_shop(p_shop_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shops s where s.id = p_shop_id and s.owner_id = (select auth.uid()));
$$;
create or replace function public.rls_owns_product(p_product_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.products p join public.shops s on s.id = p.shop_id
                 where p.id = p_product_id and s.owner_id = (select auth.uid()));
$$;
revoke all on function public.rls_owns_shop(uuid), public.rls_owns_product(uuid) from public, anon;
grant execute on function public.rls_owns_shop(uuid), public.rls_owns_product(uuid) to authenticated;

-- product_variants
alter policy "Sellers can view own product variants" on public.product_variants using ((select public.rls_owns_product(product_id)));
alter policy "sellers_update_own_product_variants" on public.product_variants using ((select public.rls_owns_product(product_id))) with check ((select public.rls_owns_product(product_id)));
alter policy "sellers_delete_own_product_variants" on public.product_variants using ((select public.rls_owns_product(product_id)));
alter policy "Seller can create own product variants" on public.product_variants with check ((select public.rls_owns_product(product_id)));
-- product_images
alter policy "Sellers can view own product images" on public.product_images using ((select public.rls_owns_product(product_id)));
alter policy "Sellers can update own product images" on public.product_images using ((select public.rls_owns_product(product_id))) with check ((select public.rls_owns_product(product_id)));
alter policy "Sellers can delete own product images" on public.product_images using ((select public.rls_owns_product(product_id)));
alter policy "Sellers can insert own product images" on public.product_images with check ((select public.rls_owns_product(product_id)));
-- products
alter policy "Seller can view own products" on public.products using ((select public.rls_owns_shop(shop_id)));
alter policy "Seller can update own products" on public.products using ((select public.rls_owns_shop(shop_id))) with check ((select public.rls_owns_shop(shop_id)));
alter policy "Sellers can update own products" on public.products using ((select public.rls_owns_shop(shop_id))) with check ((select public.rls_owns_shop(shop_id)));
alter policy "Sellers can delete own products" on public.products using ((select public.rls_owns_shop(shop_id)));
alter policy "Seller can create products in own shop" on public.products with check ((select public.rls_owns_shop(shop_id)));
alter policy "Sellers can insert own products" on public.products with check ((select public.rls_owns_shop(shop_id)));

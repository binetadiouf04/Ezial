-- Produits désactivés : la vendeuse voit toujours leurs photos et leurs tailles (signalé par la personne, 10 déc. 2026).
-- Cause : product_images et product_variants n'avaient de règle de lecture que pour les produits « actifs » (public)
-- et pour les administrateurs ; rien pour la propriétaire de la boutique. Les données n'étaient jamais supprimées,
-- seulement invisibles pour elle tant que le produit était désactivé (ou en brouillon / signalé).
-- Ajout : lecture de SES propres photos et tailles, quel que soit le statut. Rien d'autre ne change (le public ne voit
-- toujours que les produits actifs). Retour : vendeur-produits-desactives-visibles-retour.sql.
begin;
drop policy if exists "Sellers can view own product images" on public.product_images;
create policy "Sellers can view own product images" on public.product_images for select to authenticated
  using (exists (select 1 from public.products p join public.shops s on s.id = p.shop_id
                  where p.id = product_images.product_id and s.owner_id = (select auth.uid())));
drop policy if exists "Sellers can view own product variants" on public.product_variants;
create policy "Sellers can view own product variants" on public.product_variants for select to authenticated
  using (exists (select 1 from public.products p join public.shops s on s.id = p.shop_id
                  where p.id = product_variants.product_id and s.owner_id = (select auth.uid())));
commit;

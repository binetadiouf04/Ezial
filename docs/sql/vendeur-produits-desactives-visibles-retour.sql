begin;
drop policy if exists "Sellers can view own product images" on public.product_images;
drop policy if exists "Sellers can view own product variants" on public.product_variants;
commit;

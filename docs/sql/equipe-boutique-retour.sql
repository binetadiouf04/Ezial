-- Retour arrière de equipe-boutique.sql : coupe tous les accès d'équipe. Les commandes et produits ne changent pas.
drop trigger if exists trg_team_relay on public.notifications;
drop trigger if exists trg_team_order_cancelled on public.order_shops;
drop policy if exists team_products_select on public.products;
drop policy if exists team_products_insert on public.products;
drop policy if exists team_products_update on public.products;
drop policy if exists team_products_delete on public.products;
drop policy if exists team_variants_all on public.product_variants;
drop policy if exists team_images_all on public.product_images;
drop policy if exists team_product_suppliers_select on public.product_suppliers;
drop policy if exists team_transactions_select on public.seller_transactions;
drop policy if exists team_claims_select on public.order_claims;
drop policy if exists team_claim_events_select on public.order_claim_events;
drop policy if exists team_claim_photos_select on storage.objects;
-- Les fonctions existantes gardent leur appel à team_shop_ids (sans effet une fois tous les accès retirés).
update public.shop_members set revoked_at = now() where revoked_at is null;

-- Retrait de la délégation « Ezial ajoute des produits pour une boutique » (demande de la personne, 25 déc. 2026).
-- Appliquée en production (migration retrait_delegation_admin_produits) : 0 délégation existait. Annule boutiques-delegation.sql.
drop trigger if exists trg_log_admin_product_insert on public.products;
drop function if exists ezial_private.log_admin_product_insert();
drop function if exists public.admin_has_delegation(uuid);
drop function if exists public.seller_admin_delegation();
drop function if exists public.seller_set_admin_delegation(boolean);
create or replace function public.rls_owns_shop(p_shop_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$ select exists (select 1 from public.shops s where s.id = p_shop_id and s.owner_id = (select auth.uid())); $$;
create or replace function public.rls_owns_product(p_product_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$ select exists (select 1 from public.products p join public.shops s on s.id = p.shop_id where p.id = p_product_id and s.owner_id = (select auth.uid())); $$;
drop table if exists public.shop_delegation_log;
drop table if exists public.shop_delegations;

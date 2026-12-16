-- Retour arrière de stock-ezial-21-decembre.sql.
-- Refusé si des alertes clients existent (ne jamais perdre de données réelles) ou si une
-- date de disponibilité est encore fixée sur un produit (la retirer d'abord depuis Ezial Admin).
-- Idempotent.
do $$
declare v_alerts boolean := false; v_dates boolean := false;
begin
  if to_regclass('public.product_availability_alerts') is not null then
    execute 'select exists (select 1 from public.product_availability_alerts)' into v_alerts;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'available_from') then
    execute 'select exists (select 1 from public.products where available_from is not null)' into v_dates;
  end if;
  if v_alerts then raise exception 'Retour arrière refusé : des clients ont demandé à être prévenus.'; end if;
  if v_dates then raise exception 'Retour arrière refusé : une date de disponibilité est encore fixée sur un produit.'; end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from cron.job where jobname = 'availability-alerts') then
    perform cron.unschedule('availability-alerts');
  end if;
end $$;

drop trigger if exists z_availability_alerts_restock on public.product_variants;
drop trigger if exists z_availability_alerts_product on public.products;
drop trigger if exists trg_products_available_from_guard on public.products;
drop trigger if exists a_order_items_available_guard on public.order_items;
drop function if exists public.admin_set_product_available_from(uuid, timestamptz);
drop function if exists public.notify_availability_alerts(uuid);
drop function if exists public.subscribe_availability_alert(uuid);
drop function if exists public.public_pending_products();
drop function if exists ezial_private.trg_availability_alerts_product();
drop function if exists ezial_private.order_items_available_guard();
drop function if exists ezial_private.products_available_from_guard();
drop function if exists ezial_private.fr_day_month(timestamptz);
drop function if exists ezial_private.product_pending_until(uuid);
drop table if exists public.product_availability_alerts;
alter table public.products drop column if exists available_from;

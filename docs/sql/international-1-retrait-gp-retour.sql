-- Retour arrière de international-1-retrait-gp.sql (refusé si une commande « Retrait GP » existe).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.international_shipments') is not null then execute 'select count(*) from public.international_shipments' into n; end if;
  if n > 0 then raise exception 'Retour arrière refusé : des commandes Retrait GP existent.'; end if;
end $$;

do $patch$
declare v_def text; f text;
begin
  v_def := replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), E'\r', '');
  v_def := replace(v_def, E'\nv_intl boolean := coalesce(current_setting(''ezial.intl_order'', true), '''') = ''on''; -- Retrait GP (international-1-retrait-gp.sql)', '');
  v_def := replace(v_def, 'if v_needs_delivery and not v_intl then', 'if v_needs_delivery then');
  execute v_def;
  foreach f in array array['ezial_private.ensure_delivery_mission(uuid)', 'ezial_private.ensure_supplier_mission(uuid)'] loop
    if to_regprocedure(f) is null then continue; end if;
    v_def := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    execute replace(v_def, E'\n  if exists (select 1 from public.international_shipments s where s.order_id = p_order_id) then return null; end if; -- Retrait GP (international-1-retrait-gp.sql)', '');
  end loop;
end $patch$;

drop function if exists public.admin_intl_finance(timestamptz, timestamptz);
drop function if exists public.admin_intl_batches();
drop function if exists public.admin_intl_batch_update(uuid, jsonb);
drop function if exists public.admin_intl_batch_create(uuid[]);
drop function if exists public.admin_intl_update(uuid[], jsonb);
drop function if exists ezial_private.intl_set_status(uuid, text, text, boolean, uuid);
drop function if exists public.admin_intl_orders(boolean);
drop function if exists public.admin_intl_save(text, jsonb);
drop function if exists public.admin_intl_overview();
drop function if exists public.my_international_shipment(uuid);
drop function if exists public.create_international_order(jsonb);
drop function if exists public.international_cart_check(uuid[]);
drop function if exists public.international_public_info();
drop function if exists public.international_offer();
drop function if exists ezial_private.intl_destinations(boolean);
drop function if exists ezial_private.intl_open(uuid);
drop function if exists ezial_private.intl_product_eligible(uuid);
drop table if exists public.intl_shipment_events;
drop table if exists public.international_shipments;
drop table if exists public.intl_batches;
drop table if exists public.intl_product_rules;
drop table if exists public.intl_category_rules;
drop table if exists public.intl_pickup_points;
drop table if exists public.intl_cities;
drop table if exists public.intl_countries;
drop table if exists public.international_settings;
commit;

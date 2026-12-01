-- Banc : remet create_order dans son état EXACT de production (1er déc. 2026) avant la migration internationale.
-- Colonnes et fonction des campagnes promotionnelles absentes du schéma simplifié : ajoutées à l'identique (sans réduction).
alter table public.orders add column if not exists promotion_id uuid, add column if not exists promo_discount numeric not null default 0,
  add column if not exists delivery_discount numeric not null default 0;
alter table public.order_shops add column if not exists promo_allocation integer not null default 0;
alter table public.products add column if not exists descriptive_attributes jsonb not null default '{}'::jsonb;
create or replace function ezial_private.promotion_apply_to_order(p_order uuid, p_code text, p_delivery_fee integer) returns jsonb
language sql as $$ select jsonb_build_object('product_discount', 0, 'delivery_discount', 0, 'code', null, 'promotion_id', null) $$;

-- Missions de livraison telles qu'en production (vendeur-annulation : ezial_private.ensure_delivery_mission), relues le 1er déc. 2026.
CREATE OR REPLACE FUNCTION ezial_private.ensure_delivery_mission(p_order_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_all_ready boolean;
  v_mission_id uuid;
  v_stop record;
  v_stop_order integer := 0;
begin
  perform 1 from public.orders where id = p_order_id for update;

  if exists (select 1 from public.delivery_missions where order_id = p_order_id) then
    return null;
  end if;

  select bool_and(status = 'ready') into v_all_ready
  from public.order_shops
  where order_id = p_order_id and fulfillment_type = 'delivery' and status <> 'cancelled';

  if not coalesce(v_all_ready, false) then
    return null;
  end if;

  perform ezial_private.ensure_delivery_code(p_order_id);

  insert into public.delivery_missions (order_id, status, driver_earning)
  values (p_order_id, 'available', 0)
  returning id into v_mission_id;

  for v_stop in
    select shop_id from public.order_shops
    where order_id = p_order_id and fulfillment_type = 'delivery' and status <> 'cancelled'
    order by route_sequence
  loop
    v_stop_order := v_stop_order + 1;
    insert into public.delivery_stops (mission_id, shop_id, stop_order, status)
    values (v_mission_id, v_stop.shop_id, v_stop_order, 'pending');
  end loop;

  return v_mission_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_delivery_mission_when_ready()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.fulfillment_type <> 'delivery' or new.status <> 'ready' then
    return new;
  end if;
  perform ezial_private.ensure_delivery_mission(new.order_id);
  return new;
end;
$function$;

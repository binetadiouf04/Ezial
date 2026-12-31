-- Commandes GP (Retrait GP) : course du livreur jusqu'au siège + disponibilité des livreurs (demandes de la personne, 31 déc. 2026).
-- Appliquée en production le 31 déc. 2026, avec son accord.
--  * La cliente paie la collecte au prix d'une livraison normale (points de collecte → siège, même barème, 500 F au moins) ;
--    le livreur gagne exactement ce montant. Ezial ne complète rien.
--  * Devis exact : calculate-delivery-fee avec le siège comme destination (payload « collectQuoteId ») ; sinon distance estimée.
--  * La course se crée quand toutes les parts sont prêtes. Rien à aller chercher (tout est au siège) : pas de course.
--  * À l'arrivée, le livreur tape un code lu dans Ezial Admin (admin_gp_delivery_code), jamais montré à la cliente.
--  * La commande GP ne devient jamais « livrée » à cause de cette course : son suivi reste celui de l'expédition.
--  * Disponibilité : le livreur indique Disponible / Indisponible, l'admin le voit. Information seulement.
-- Retour : gp-course-siege-retour.sql.
begin;
create table if not exists ezial_private.gp_course_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.gp_course_sauvegarde from public, anon, authenticated;

create or replace function ezial_private.is_gp_order(p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.international_shipments s where s.order_id = p_order);
$$;
create or replace function ezial_private.at_hq(p_lat numeric, p_lng numeric) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.haversine_km(h.latitude, h.longitude, p_lat, p_lng) <= 0.06 from public.delivery_hub_settings h
                    where h.id and p_lat is not null and p_lng is not null), false);
$$;

-- Prix de la collecte d'un panier GP jusqu'au siège.
create or replace function ezial_private.gp_collect(p_items jsonb, p_quote uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare h public.delivery_hub_settings; q public.delivery_route_quotes; v_pts jsonb; v_far jsonb; v_missing integer; v_n integer; v_match integer; v_m numeric; v_fee integer;
begin
  select * into h from public.delivery_hub_settings where id;
  with src as (
    select distinct p.shop_id, su.id as sup, coalesce(su.latitude, s.latitude) as la, coalesce(su.longitude, s.longitude) as lo,
           (su.id is not null and su.latitude is null) or s.latitude is null as nogps
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) it
      join public.products p on p.id = nullif(it->>'productId', '')::uuid
      join public.shops s on s.id = p.shop_id
      left join public.product_suppliers ps on ps.product_id = p.id
      left join public.suppliers su on su.id = ps.supplier_id),
  d as (select distinct round(la, 5) as la, round(lo, 5) as lo from src where la is not null and lo is not null)
  select coalesce((select jsonb_agg(jsonb_build_object('la', la, 'lo', lo)) from d), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('la', la, 'lo', lo)) from d where not ezial_private.at_hq(la, lo)), '[]'::jsonb),
         (select count(*) from src where nogps)
    into v_pts, v_far, v_missing;
  v_n := jsonb_array_length(v_far);
  if p_quote is not null then
    select * into q from public.delivery_route_quotes where id = p_quote and user_id = p_user and created_at > now() - interval '24 hours';
    if q.id is not null and ezial_private.at_hq(q.client_lat, q.client_lng) and jsonb_array_length(q.pickup_points) = jsonb_array_length(v_pts) then
      select count(*) into v_match from jsonb_array_elements(v_pts) a
       where exists (select 1 from jsonb_array_elements(q.pickup_points) b
                      where abs((b->>'lat')::numeric - (a->>'la')::numeric) <= 0.00002 and abs((b->>'lng')::numeric - (a->>'lo')::numeric) <= 0.00002);
      if v_match = jsonb_array_length(v_pts) then v_m := q.total_meters; end if;
    end if;
  end if;
  if v_m is null and v_n > 0 then
    if v_n > 5 then v_m := 40000;   -- au-delà : tarif plafonné
    else
      with recursive p as (select ord::int as i, (e->>'la')::numeric as la, (e->>'lo')::numeric as lo from jsonb_array_elements(v_far) with ordinality x(e, ord)),
      r as (select array[i] as path, la, lo, 0::numeric as km from p
            union all
            select r.path || p.i, p.la, p.lo, r.km + public.haversine_km(r.la, r.lo, p.la, p.lo)::numeric from r join p on not p.i = any (r.path))
      select min(r.km + public.haversine_km(r.la, r.lo, h.latitude, h.longitude)::numeric) * 1000 * 1.4 into v_m from r where cardinality(r.path) = v_n;
      return jsonb_build_object('fee', greatest(500, coalesce(ezial_private.delivery_fee_for_meters(v_m), 500)) + 500 * v_missing, 'meters', round(v_m), 'exact', false, 'course', true);
    end if;
  end if;
  v_fee := greatest(500, coalesce(ezial_private.delivery_fee_for_meters(v_m), 500)) + 500 * v_missing;
  return jsonb_build_object('fee', v_fee, 'meters', round(v_m), 'exact', q.id is not null and v_m is not null, 'course', v_n > 0 or v_missing > 0);
end $$;

-- Course jusqu'au siège, une seule par commande.
create or replace function ezial_private.ensure_gp_mission(p_order_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; v_mission uuid; v_shop record; v_i integer := 0;
begin
  if exists (select 1 from public.delivery_missions where order_id = p_order_id) then perform ezial_private.add_supplier_stops(p_order_id); return null; end if;
  select * into s from public.international_shipments where order_id = p_order_id;
  if s.order_id is null or s.status <> 'collecting' or public.order_is_unpaid(p_order_id)
     or exists (select 1 from public.orders o where o.id = p_order_id and o.status = 'cancelled')
     or not coalesce((select bool_and(os.status = 'ready') from public.order_shops os where os.order_id = p_order_id and os.status <> 'cancelled'), false)
     or not exists (select 1 from ezial_private.order_collection_points(p_order_id)) then return null; end if;
  perform ezial_private.ensure_delivery_code(p_order_id);
  insert into public.delivery_missions (order_id, status, driver_earning)
  values (p_order_id, 'available', greatest(coalesce((s.pricing->>'collectXof')::integer, 500), 0)) returning id into v_mission;
  for v_shop in select os.shop_id from public.order_shops os join public.shops sh on sh.id = os.shop_id
                 where os.order_id = p_order_id and os.status <> 'cancelled'
                   and (not ezial_private.at_hq(sh.latitude, sh.longitude)
                        or exists (select 1 from public.order_supplier_lines l join public.order_items oi on oi.id = l.order_item_id where oi.order_shop_id = os.id))
                 order by os.route_sequence loop
    v_i := v_i + 1;
    insert into public.delivery_stops (mission_id, shop_id, stop_order, status) values (v_mission, v_shop.shop_id, v_i, 'pending');
  end loop;
  perform ezial_private.add_supplier_stops(p_order_id);
  return v_mission;
end $$;

-- Code à donner au livreur à l'arrivée au siège (administrateurs seulement, commandes GP seulement).
create or replace function public.admin_gp_delivery_code(p_order_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return (select jsonb_build_object('code', c.code, 'status', m.status, 'gain', m.driver_earning)
            from public.delivery_missions m join ezial_private.delivery_codes c on c.order_id = m.order_id
           where m.order_id = p_order_id and m.status <> 'cancelled' and ezial_private.is_gp_order(p_order_id) limit 1);
end $$;

-- Disponibilité des livreurs.
create table if not exists ezial_private.driver_availability (
  driver_id uuid primary key references public.profiles(id) on delete cascade, available boolean not null, updated_at timestamptz not null default now());
revoke all on table ezial_private.driver_availability from public, anon, authenticated;
create or replace function public.driver_availability() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_driver();
begin return (select a.available from ezial_private.driver_availability a where a.driver_id = v); end $$;
create or replace function public.driver_set_availability(p_available boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_driver();
begin
  if p_available is null then raise exception 'Choix manquant.' using errcode = 'P0001'; end if;
  insert into ezial_private.driver_availability (driver_id, available) values (v, p_available)
  on conflict (driver_id) do update set available = excluded.available, updated_at = now();
  return p_available;
end $$;
create or replace function public.admin_driver_availability() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('driverId', p.id, 'available', a.available, 'updatedAt', a.updated_at,
           'active', (select count(*) from public.delivery_missions m where m.driver_id = p.id and m.status in ('accepted', 'picking_up', 'out_for_delivery'))))
           from public.profiles p left join ezial_private.driver_availability a on a.driver_id = p.id where p.role = 'driver'::public.user_role), '[]'::jsonb);
end $$;

-- Devis GP : collecte au prix d'une livraison normale.
drop function if exists ezial_private.intl_quote_items(uuid, integer, jsonb);
create function ezial_private.intl_quote_items(p_city_id uuid, p_weight_g integer, p_items jsonb, p_quote uuid default null, p_user uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q jsonb; c jsonb; v_shops integer; v_collect integer;
begin
  q := ezial_private.intl_quote_cart(p_city_id, p_weight_g, ezial_private.intl_cart_has_perfume(p_items));
  if q is null then return null; end if;
  select greatest(count(distinct p.shop_id)::int, 1) into v_shops
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) it join public.products p on p.id = nullif(it->>'productId', '')::uuid;
  c := ezial_private.gp_collect(p_items, p_quote, p_user);
  v_collect := (c->>'fee')::int;
  return q || jsonb_build_object('gpXof', (q->>'priceXof')::int, 'collectXof', v_collect, 'shopCount', v_shops, 'collectRule', 'distance',
    'collectMeters', c->'meters', 'collectExact', c->'exact', 'collectCourse', c->'course',
    'priceXof', (q->>'priceXof')::int + v_collect,
    'priceDisplay', round(((q->>'priceXof')::int + v_collect) / (q->>'fxXofPerUnit')::numeric, 2));
end $$;

do $do$
declare r record; d text; n integer;
begin
  insert into ezial_private.gp_course_sauvegarde (name, def)
  select x, pg_get_functiondef(x::regprocedure) from unnest(array['public.international_quote(uuid,jsonb)', 'public.create_international_order(jsonb)',
    'ezial_private.ensure_delivery_mission(uuid)', 'ezial_private.ensure_supplier_mission(uuid)', 'ezial_private.order_collection_points(uuid)',
    'public.driver_mission_items(uuid)', 'public.driver_mission_amounts()', 'ezial_private.trg_sync_order_progress()', 'public.notify_customer_mission_status()',
    'ezial_private.trg_finance_refresh()', 'ezial_private.order_shop_delivered(uuid)', 'public.has_received_product(uuid)', 'public.get_order_delivery_status(uuid)',
    'public.get_order_delivery_statuses(uuid[])', 'public.track_order(text,text,text)', 'public.get_order_delivery_code(uuid)', 'public.dispatch_order_reminders()']) x
  on conflict (name) do nothing;
  for r in select * from (values
    ('public.international_quote(uuid,jsonb)', '(p_city_id uuid, p_items jsonb)', '(p_city_id uuid, p_items jsonb, p_collect_quote uuid DEFAULT NULL::uuid)'),
    ('public.international_quote(uuid,jsonb,uuid)', $a$(v_w->>'totalG')::int, p_items)$a$, $a$(v_w->>'totalG')::int, p_items, p_collect_quote, (select auth.uid()))$a$),
    ('public.international_quote(uuid,jsonb,uuid)', $a$'shopCount', v_q->'shopCount',$a$, $a$'shopCount', v_q->'shopCount', 'collectRule', 'distance', 'collectCourse', v_q->'collectCourse', 'collectExact', v_q->'collectExact', 'hq', (select jsonb_build_object('lat', h.latitude, 'lng', h.longitude) from public.delivery_hub_settings h where h.id),$a$),
    ('public.create_international_order(jsonb)', $a$(v_w->>'totalG')::int, v_items)$a$, $a$(v_w->>'totalG')::int, v_items, nullif(payload->>'collectQuoteId', '')::uuid, v_uid)$a$),
    ('ezial_private.ensure_delivery_mission(uuid)', $a$where s.order_id = p_order_id) then return null; end if;$a$, $a$where s.order_id = p_order_id) then return ezial_private.ensure_gp_mission(p_order_id); end if;$a$),
    ('ezial_private.ensure_supplier_mission(uuid)', $a$where s.order_id = p_order_id) then return null; end if;$a$, $a$where s.order_id = p_order_id) then return ezial_private.ensure_gp_mission(p_order_id); end if;$a$),
    ('ezial_private.order_collection_points(uuid)', 'nm, src, sup, shp from pts;', $a$nm, src, sup, shp from pts where not (src = 'shop' and ezial_private.is_gp_order(p_order_id) and ezial_private.at_hq(lat, lng));$a$),
    ('public.driver_mission_items(uuid)', $a$and os.status <> 'cancelled'$a$, $a$and os.status <> 'cancelled'
       and not (l.supplier_id is null and ezial_private.is_gp_order(i.order_id) and (select ezial_private.at_hq(sh.latitude, sh.longitude) from public.shops sh where sh.id = i.shop_id))$a$),
    ('public.driver_mission_amounts()', 'select dm.id, greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0)::integer', 'select dm.id, (case when ezial_private.is_gp_order(o.id) then greatest(coalesce(dm.driver_earning, 0), 0) else greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0) end)::integer'),
    ('ezial_private.trg_sync_order_progress()', $a$if tg_table_name = 'delivery_missions' then$a$, $a$if ezial_private.is_gp_order(new.order_id) then null; -- course jusqu'au siège
    elsif tg_table_name = 'delivery_missions' then$a$),
    ('public.notify_customer_mission_status()', $a$if new.status not in ('out_for_delivery', 'delivered') then$a$, $a$if new.status not in ('out_for_delivery', 'delivered') or ezial_private.is_gp_order(new.order_id) then$a$),
    ('ezial_private.trg_finance_refresh()', $a$perform ezial_private.emit_event('order.delivery_started', new.order_id);$a$, $a$if not ezial_private.is_gp_order(new.order_id) then perform ezial_private.emit_event('order.delivery_started', new.order_id); end if;$a$),
    ('ezial_private.order_shop_delivered(uuid)', $a$where m.order_id = os.order_id and m.status = 'delivered'$a$, $a$where m.order_id = os.order_id and m.status = 'delivered' and not ezial_private.is_gp_order(m.order_id)$a$),
    ('public.has_received_product(uuid)', $a$where m.order_id = o.id and m.status = 'delivered'$a$, $a$where m.order_id = o.id and m.status = 'delivered' and not ezial_private.is_gp_order(m.order_id)$a$),
    ('public.get_order_delivery_status(uuid)', 'where order_id = p_order_id', 'where order_id = p_order_id and not ezial_private.is_gp_order(p_order_id)'),
    ('public.get_order_delivery_statuses(uuid[])', 'where order_id = o.id', 'where order_id = o.id and not ezial_private.is_gp_order(o.id)'),
    ('public.track_order(text,text,text)', 'where m.order_id = o.id order by m.created_at desc limit 1;', 'where m.order_id = o.id and not ezial_private.is_gp_order(o.id) order by m.created_at desc limit 1;'),
    ('public.get_order_delivery_code(uuid)', 'where c.order_id = p_order_id;', 'where c.order_id = p_order_id and not ezial_private.is_gp_order(p_order_id);'),
    ('public.dispatch_order_reminders()', $a$where dm.order_id = o.id and dm.status = 'delivered'$a$, $a$where dm.order_id = o.id and dm.status = 'delivered' and not ezial_private.is_gp_order(o.id)$a$)
  ) v(f, a, b) loop
    d := pg_get_functiondef(r.f::regprocedure);
    if position(r.b in d) > 0 then continue; end if;
    n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '% a changé (% fois). Rien n''a été modifié.', r.f, n; end if;
    execute replace(d, r.a, r.b);
    if r.f = 'public.international_quote(uuid,jsonb)' then drop function public.international_quote(uuid, jsonb); end if;
  end loop;
end $do$;

revoke all on function ezial_private.is_gp_order(uuid), ezial_private.at_hq(numeric, numeric), ezial_private.gp_collect(jsonb, uuid, uuid), ezial_private.ensure_gp_mission(uuid),
  ezial_private.intl_quote_items(uuid, integer, jsonb, uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_gp_delivery_code(uuid), public.driver_availability(), public.driver_set_availability(boolean), public.admin_driver_availability(),
  public.international_quote(uuid, jsonb, uuid) from public, anon;
grant execute on function public.admin_gp_delivery_code(uuid), public.driver_availability(), public.driver_set_availability(boolean), public.admin_driver_availability(),
  public.international_quote(uuid, jsonb, uuid) to authenticated, service_role;
commit;

-- Livreur : une mission disponible montre les vrais points de collecte (nom et adresse du fournisseur), pas « Ezial Boutique ».
-- Appliquée en production le 29 déc. 2026 (migration livreur_missions_points_de_collecte_reels). Lecture seule, aucun prix ni téléphone.
-- Retour arrière : remettre `stops` depuis public.delivery_stops (la sous-requête de repli ci-dessous, seule).

create or replace function public.driver_available_missions()
 returns table(mission_id uuid, order_id uuid, order_number text, created_at timestamp with time zone, neighborhood text, delivery_address text, delivery_latitude numeric, delivery_longitude numeric, preferred_delivery_slot text, preferred_delivery_date date, is_urgent boolean, stops jsonb)
 language plpgsql stable security definer set search_path to '' as $f$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false)) then return; end if;
  return query
  select dm.id, o.id, o.order_number, dm.created_at, o.neighborhood, o.delivery_address,
    o.delivery_latitude, o.delivery_longitude, o.preferred_delivery_slot, o.preferred_delivery_date, coalesce(o.is_urgent, false),
    coalesce(
      (select jsonb_agg(jsonb_build_object('stop_id', coalesce(c.supplier_id, c.shop_id), 'shop_id', coalesce(c.supplier_id, c.shop_id), 'stop_order', c.seq, 'status', 'pending', 'picked_up_at', null,
               'shop_name', c.name, 'shop_neighborhood', case when c.supplier_id is null then s.neighborhood else su.neighborhood end,
               'shop_address', case when c.supplier_id is null then s.address_text else su.address_text end,
               'shop_latitude', case when c.source = 'supplier_fallback' then null else c.latitude end, 'shop_longitude', case when c.source = 'supplier_fallback' then null else c.longitude end) order by c.seq)
         from ezial_private.order_collection_points(o.id) c left join public.shops s on s.id = c.shop_id left join public.suppliers su on su.id = c.supplier_id),
      (select jsonb_agg(jsonb_build_object('stop_id', ds.id, 'shop_id', ds.shop_id, 'stop_order', ds.stop_order, 'status', ds.status, 'picked_up_at', ds.picked_up_at,
               'shop_name', s.name, 'shop_neighborhood', s.neighborhood, 'shop_address', s.address_text, 'shop_latitude', s.latitude, 'shop_longitude', s.longitude) order by ds.stop_order)
         from public.delivery_stops ds left join public.shops s on s.id = ds.shop_id where ds.mission_id = dm.id),
      '[]'::jsonb)
  from public.delivery_missions dm join public.orders o on o.id = dm.order_id
  where dm.status = 'available' and dm.driver_id is null and (dm.only_driver_id is null or dm.only_driver_id = auth.uid() /* only_driver */) and public.driver_zone_allows(auth.uid(), o.delivery_latitude, o.delivery_longitude)
  order by dm.created_at desc;
end; $f$;

-- Articles à prendre à chaque point (même jour). Retour : drop function public.driver_mission_items(uuid);
create or replace function public.driver_mission_items(p_mission_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
-- Livreur : les articles à prendre à chaque point de collecte (nom, quantité, taille/couleur, photo), pour préparer ses sacs.
-- Avant l'acceptation comme après. Jamais de prix, de coût fournisseur ni de coordonnées de la cliente.
declare m public.delivery_missions; o public.orders; v_uid uuid := (select auth.uid());
begin
  select * into m from public.delivery_missions where id = p_mission_id;
  select * into o from public.orders where id = m.order_id;
  if v_uid is null or m.id is null or not (
    coalesce(m.driver_id = v_uid, false) or ezial_private.is_ops_admin(v_uid)
    or (m.status = 'available' and m.driver_id is null and (m.only_driver_id is null or m.only_driver_id = v_uid)
        and exists (select 1 from public.profiles p where p.id = v_uid and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false))
        and public.driver_zone_allows(v_uid, o.delivery_latitude, o.delivery_longitude))) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('pointId', x.point_id, 'items', x.items)) from (
    select coalesce(l.supplier_id, i.shop_id) as point_id,
           jsonb_agg(jsonb_build_object('name', i.product_name, 'quantity', i.quantity, 'options', i.selected_options, 'waistCm', i.waist_cm,
             'imagePath', coalesce(i.image_url, (select pi.storage_path from public.product_images pi where pi.product_id = i.product_id and coalesce(pi.media_type, 'image') = 'image'
                                                  order by (pi.is_primary is true) desc, pi.sort_order limit 1))) order by i.created_at, i.id) as items
      from public.order_items i
      join public.order_shops os on os.id = i.order_shop_id
      left join public.order_supplier_lines l on l.order_item_id = i.id
     where i.order_id = m.order_id and os.fulfillment_type = 'delivery' and os.status <> 'cancelled'
     group by 1) x), '[]'::jsonb);
end $f$;
revoke all on function public.driver_mission_items(uuid) from public, anon;
grant execute on function public.driver_mission_items(uuid) to authenticated;

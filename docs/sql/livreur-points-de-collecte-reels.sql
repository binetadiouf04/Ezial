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

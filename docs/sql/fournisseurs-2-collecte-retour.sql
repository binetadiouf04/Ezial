-- Retour arrière de fournisseurs-2-collecte.sql : create_order retrouve la route par les boutiques ; objets de la phase 2 supprimés.
-- L'historique du journal logistique (order_logistics) est supprimé avec sa table (données d'analyse uniquement, aucun montant dû).
begin;
do $patch$
declare v_def text; v_new text;
  v_new_route text := E'for v_route_shop in\nselect\ns.latitude,\ns.longitude,\ns.name\nfrom public.order_shops os\njoin public.shops s\non s.id = os.shop_id\nwhere os.order_id = v_order.id\nand os.fulfillment_type = ''delivery''\norder by os.route_sequence\nloop';
  v_old_route text := E'for v_route_shop in\nselect\ncp.latitude,\ncp.longitude,\ncp.name\nfrom ezial_private.order_collection_points(v_order.id) cp\norder by cp.seq\nloop';
  v_new_fee text := E'v_delivery_fee :=\npublic.calculate_delivery_fee(v_distance_km);';
  v_old_fee text := E'v_delivery_fee :=\npublic.calculate_delivery_fee(v_distance_km)\n+ public.collection_extra_fee(ezial_private.order_collection_point_count(v_order.id));\nperform ezial_private.record_order_logistics(v_order.id, v_distance_km, v_delivery_fee);';
begin
  v_def := replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), E'\r', '');
  if position('order_collection_points' in v_def) = 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old_route, ''))) / length(v_old_route) <> 1
     or (length(v_def) - length(replace(v_def, v_old_fee, ''))) / length(v_old_fee) <> 1 then
    raise exception 'create_order a changé depuis la phase 2 : retour arrière refusé, rien n''a été modifié.';
  end if;
  v_new := replace(replace(v_def, v_old_route, v_new_route), v_old_fee, v_new_fee);
  execute v_new;
end $patch$;
drop function if exists ezial_private.record_order_logistics(uuid, numeric, numeric);
drop function if exists public.collection_extra_fee(integer);
drop function if exists ezial_private.order_collection_point_count(uuid);
drop function if exists ezial_private.order_collection_points(uuid);
drop table if exists public.order_logistics;
drop table if exists public.delivery_collection_settings;
commit;

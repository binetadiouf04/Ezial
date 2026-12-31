-- Retour arrière de docs/sql/collab-sans-course.sql : une commande collab recrée une course de livreur.
do $m$
declare f text;
begin
  foreach f in array array['ezial_private.ensure_gp_mission(uuid)','ezial_private.ensure_delivery_mission(uuid)','ezial_private.ensure_supplier_mission(uuid)'] loop
    execute replace(pg_get_functiondef(f::regprocedure), '  if ezial_private.order_is_collab(p_order_id) then return null; end if; -- collab : pas de course, pick up demandé à part' || E'\n', '');
  end loop;
end $m$;

-- Retour : missions créées de nouveau avec un gain à 0 (les gains déjà renseignés ne sont pas effacés).
do $patch$
declare v_def text; a text; b text;
begin
  v_def := replace(pg_get_functiondef('ezial_private.ensure_delivery_mission(uuid)'::regprocedure), E'\r', '');
  if position('livreurs-gains' in v_def) > 0 then
    a := $x$  values (p_order_id, 'available',
          -- livreurs-gains : le livreur touche les frais de livraison de la course.
          (select greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0) from public.orders o where o.id = p_order_id))$x$;
    b := $x$  values (p_order_id, 'available', 0)$x$;
    execute replace(v_def, a, b);
  end if;
end $patch$;

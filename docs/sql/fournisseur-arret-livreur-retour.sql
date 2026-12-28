-- Retour arrière de fournisseur-arret-livreur.sql. La protection « jamais de second versement » (point 4) est gardée.
do $mig$
declare d text;
begin
  d := pg_get_functiondef('ezial_private.ensure_supplier_mission(uuid)'::regprocedure);
  execute replace(d, 'perform ezial_private.add_supplier_stops(p_order_id); return null;', 'return null;');
  d := pg_get_functiondef('public.driver_mission_route(uuid)'::regprocedure);
  execute regexp_replace(d, 'else m\.status in \(''out_for_delivery'', ''delivered''\) or \(\(exists .*?/\* arret-enregistre \*/\s+and not exists', 'else (not exists');
end $mig$;
drop function if exists ezial_private.add_supplier_stops(uuid);

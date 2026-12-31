-- Retour arrière de docs/sql/gp-sans-livreur.sql (la table est gardée, sans effet).
do $m$
declare d text := pg_get_functiondef('ezial_private.ensure_gp_mission(uuid)'::regprocedure);
begin
  execute replace(d, '  if exists (select 1 from ezial_private.orders_sans_livreur x where x.order_id = p_order_id) then return null; end if; -- commande sans livreur' || E'\n', '');
end $m$;

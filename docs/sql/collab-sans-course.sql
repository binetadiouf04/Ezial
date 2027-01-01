-- Colis collab (COLLAB01) : jamais de course de livreur (demande de la personne, 31 déc. 2026). Elle demande un « pick up » à part.
-- Les autres commandes, internationales comprises, gardent leur livreur. L'étiquette reste imprimable dans la fiche commande.
-- Remplace le réglage par commande orders_sans_livreur (créé le même jour, jamais utilisé).
-- Appliquée en production le 31 déc. 2026.
-- Retour : docs/sql/collab-sans-course-retour.sql
create or replace function ezial_private.order_is_collab(p_order uuid) returns boolean language sql stable security definer set search_path to '' as $f$
  select coalesce((select ezial_private.promotion_is_collab(o.promotion_id) from public.orders o where o.id = p_order), false)
$f$;
revoke all on function ezial_private.order_is_collab(uuid) from public, anon, authenticated;
do $m$
declare r record; d text; n text; a constant text := '  if ezial_private.order_is_collab(p_order_id) then return null; end if; -- collab : pas de course, pick up demandé à part';
begin
  for r in select unnest(array['ezial_private.ensure_gp_mission(uuid)','ezial_private.ensure_delivery_mission(uuid)','ezial_private.ensure_supplier_mission(uuid)']) f loop
    d := pg_get_functiondef(r.f::regprocedure);
    d := replace(d, '  if exists (select 1 from ezial_private.orders_sans_livreur x where x.order_id = p_order_id) then return null; end if; -- commande sans livreur' || E'\n', '');
    if position('order_is_collab' in d) = 0 then
      n := regexp_replace(d, E'\nbegin\r?\n', E'\nbegin\n' || a || E'\n');
      if n = d then raise exception 'Début attendu absent de %', r.f; end if;
      d := n;
    end if;
    execute d;
  end loop;
end $m$;
drop table if exists ezial_private.orders_sans_livreur;

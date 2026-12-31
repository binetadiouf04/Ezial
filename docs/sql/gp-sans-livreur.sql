-- Commande GP « sans livreur » (demande de la personne, 31 déc. 2026) : la commande notée ici ne crée jamais de course de livreur.
-- Appliquée en production le 31 déc. 2026. Aucun effet sur les autres commandes.
-- Retour : docs/sql/gp-sans-livreur-retour.sql
create table if not exists ezial_private.orders_sans_livreur (order_id uuid primary key references public.orders(id) on delete cascade, created_at timestamptz not null default now(), created_by uuid);
revoke all on table ezial_private.orders_sans_livreur from public, anon, authenticated;
do $m$
declare d text := pg_get_functiondef('ezial_private.ensure_gp_mission(uuid)'::regprocedure); a constant text := '  if exists (select 1 from public.delivery_missions where order_id = p_order_id) then perform';
begin
  if position('orders_sans_livreur' in d) > 0 then return; end if;
  if (length(d)-length(replace(d,a,'')))/length(a) <> 1 then raise exception 'ensure_gp_mission a changé. Rien n''a été modifié.'; end if;
  execute replace(d, a, '  if exists (select 1 from ezial_private.orders_sans_livreur x where x.order_id = p_order_id) then return null; end if; -- commande sans livreur' || E'\n' || a);
end $m$;

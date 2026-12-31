-- Livreur : distance réelle par la route (demande de la personne, 31 déc. 2026, signalé par Pierre).
-- Appliquée en production le 31 déc. 2026.
-- L'écran affichait une distance à vol d'oiseau ; le prix et le gain, eux, suivent déjà la distance routière du devis.
-- Lecture seule : mêmes droits que driver_mission_items (mission du livreur, ou disponible pour lui).
-- Retour : drop function public.driver_mission_distance(uuid);
create or replace function public.driver_mission_distance(p_mission_id uuid) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare m public.delivery_missions; v_uid uuid := (select auth.uid());
begin
  select * into m from public.delivery_missions where id = p_mission_id;
  if v_uid is null or m.id is null or not (coalesce(m.driver_id = v_uid, false) or ezial_private.is_ops_admin(v_uid)
     or exists (select 1 from public.driver_available_missions() a where a.mission_id = m.id)) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  return coalesce((select r.total_meters from public.order_delivery_routes r where r.order_id = m.order_id),
    -- Commande internationale : seulement si la distance vient du devis routier, jamais l'estimation.
    (select (s.pricing->>'collectMeters')::integer from public.international_shipments s where s.order_id = m.order_id and (s.pricing->>'collectExact')::boolean));
end $$;
revoke all on function public.driver_mission_distance(uuid) from public, anon;
grant execute on function public.driver_mission_distance(uuid) to authenticated, service_role;

-- Correctif des zones de livreur (17 déc. 2026) : la règle d'accès aux missions (« Drivers can view available or own
-- missions », migration livreurs-zones.sql) lisait la table orders pour connaître la position de livraison ; la règle de
-- orders (« drivers_select_orders_for_missions ») relit delivery_missions : « infinite recursion detected in policy for
-- relation delivery_missions ». Conséquence : un livreur ne pouvait plus lire delivery_missions ni delivery_stops
-- directement (l'application affichait une liste vide ; la fonction driver_available_missions fonctionnait seule).
-- Correctif : la position est lue par une fonction SECURITY DEFINER (public.driver_mission_zone_ok), qui ne passe pas par la
-- règle de orders ; aucune autre règle n'est modifiée. Même logique de zone qu'avant (driver_zone_allows), même réserve
-- « only_driver_id » (mission-livreur-reservee.sql). Idempotent. Retour : livreurs-zones-recursion-retour.sql.
begin;
create or replace function public.driver_mission_zone_ok(p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.driver_zone_allows((select auth.uid()), o.delivery_latitude, o.delivery_longitude)
                     from public.orders o where o.id = p_order), false);
$$;
revoke all on function public.driver_mission_zone_ok(uuid) from public, anon;
grant execute on function public.driver_mission_zone_ok(uuid) to authenticated;

do $pol$
declare v_q text;
begin
  select pg_get_expr(polqual, polrelid) into v_q from pg_policy where polrelid = 'public.delivery_missions'::regclass and polname = 'Drivers can view available or own missions';
  if v_q is null then raise exception 'Politique « Drivers can view available or own missions » introuvable. Rien n''a été modifié.'; end if;
  if position('driver_mission_zone_ok' in v_q) = 0 then
    execute format('alter policy %I on public.delivery_missions using (%s)', 'Drivers can view available or own missions',
      $q$(driver_id = (select auth.uid())) or ((status = 'available'::text)
         and ((only_driver_id is null) or (only_driver_id = (select auth.uid())))
         and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false))
         and public.driver_mission_zone_ok(order_id))$q$);
  end if;
end $pol$;
commit;

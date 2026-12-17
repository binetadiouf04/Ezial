-- Retour arrière de livreurs-zones-recursion.sql : remet la règle d'avant (qui provoquait la récursion). Idempotent.
begin;
do $pol$
declare v_q text;
begin
  select pg_get_expr(polqual, polrelid) into v_q from pg_policy where polrelid = 'public.delivery_missions'::regclass and polname = 'Drivers can view available or own missions';
  if position('driver_mission_zone_ok' in v_q) > 0 then
    execute format('alter policy %I on public.delivery_missions using (%s)', 'Drivers can view available or own missions',
      $q$(driver_id = (select auth.uid())) or ((status = 'available'::text)
         and ((only_driver_id is null) or (only_driver_id = (select auth.uid())))
         and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false))
         and public.driver_zone_allows((select auth.uid()), (select o.delivery_latitude from public.orders o where o.id = delivery_missions.order_id), (select o.delivery_longitude from public.orders o where o.id = delivery_missions.order_id)))$q$);
  end if;
end $pol$;
drop function if exists public.driver_mission_zone_ok(uuid);
commit;

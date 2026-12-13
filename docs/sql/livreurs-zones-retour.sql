-- Retour arrière de livreurs-zones.sql.
do $$
declare d text;
begin
  d := coalesce(pg_get_functiondef(to_regprocedure('public.driver_available_missions()')), '');
  if position('driver_zone_allows' in d) > 0 then
    execute replace(d, ' and public.driver_zone_allows(auth.uid(), o.delivery_latitude, o.delivery_longitude)', '');
  end if;
  d := coalesce(pg_get_functiondef(to_regprocedure('public.accept_delivery_mission(uuid)')), '');
  if position('driver_zone_allows' in d) > 0 then
    execute replace(d, '
    and public.driver_zone_allows(auth.uid(), (select o.delivery_latitude from public.orders o where o.id = delivery_missions.order_id),
                                              (select o.delivery_longitude from public.orders o where o.id = delivery_missions.order_id))', '');
  end if;
  d := coalesce(pg_get_functiondef(to_regprocedure('public.notify_drivers_new_mission()')), '');
  if position('driver_zone_allows' in d) > 0 then
    execute replace(d, '
      and public.driver_zone_allows(id, (select o.delivery_latitude from public.orders o where o.id = new.order_id),
                                        (select o.delivery_longitude from public.orders o where o.id = new.order_id))', '');
  end if;
end $$;
drop policy if exists "Drivers can view available or own missions" on public.delivery_missions;
create policy "Drivers can view available or own missions" on public.delivery_missions for select to authenticated
  using (driver_id = (select auth.uid())
         or (status = 'available'
             and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false))));
drop function if exists public.admin_set_driver_zone(uuid, text);
drop function if exists public.driver_zone_allows(uuid, numeric, numeric);
drop function if exists ezial_private.dakar_zone(numeric, numeric);
alter table public.profiles drop constraint if exists profiles_delivery_zone_check;
alter table public.profiles drop column if exists delivery_zone;

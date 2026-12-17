-- Retour arrière de mission-livreur-reservee.sql : toutes les missions redeviennent visibles de tous les livreurs. Idempotent.
begin;
create or replace function pg_temp.od_unpatch(p_sig text, p_new text, p_old text) returns void language plpgsql as $f$
declare v_def text;
begin
  v_def := replace(pg_get_functiondef(p_sig::regprocedure), E'\r', '');
  if position('only_driver' in v_def) = 0 then return; end if;
  execute replace(v_def, p_new, p_old);
end $f$;
select pg_temp.od_unpatch('public.driver_available_missions()',
  'where dm.status = ''available'' and dm.driver_id is null and (dm.only_driver_id is null or dm.only_driver_id = auth.uid() /* only_driver */) and public.driver_zone_allows(',
  'where dm.status = ''available'' and dm.driver_id is null and public.driver_zone_allows(');
select pg_temp.od_unpatch('public.accept_delivery_mission(uuid)',
  'where id = p_mission_id and driver_id is null and status = ''available'' and (only_driver_id is null or only_driver_id = auth.uid() /* only_driver */)',
  'where id = p_mission_id and driver_id is null and status = ''available''');
do $pol$
declare v_q text;
begin
  select pg_get_expr(polqual, polrelid) into v_q from pg_policy where polrelid = 'public.delivery_missions'::regclass and polname = 'Drivers can view available or own missions';
  if position('only_driver_id' in v_q) > 0 then
    execute format('alter policy %I on public.delivery_missions using (%s)', 'Drivers can view available or own missions',
      replace(v_q, '((only_driver_id IS NULL) OR (only_driver_id = ( SELECT auth.uid() AS uid))) AND ', ''));
  end if;
  select pg_get_expr(polqual, polrelid) into v_q from pg_policy where polrelid = 'public.delivery_stops'::regclass and polname = 'drivers_select_available_mission_stops';
  if position('only_driver_id' in v_q) > 0 then
    execute format('alter policy %I on public.delivery_stops using (%s)', 'drivers_select_available_mission_stops',
      replace(v_q, '((dm.only_driver_id IS NULL) OR (dm.only_driver_id = ( SELECT auth.uid() AS uid))) AND ', ''));
  end if;
end $pol$;
alter table public.delivery_missions drop column if exists only_driver_id;
commit;

-- Retour arrière de fournisseurs-4-missions.sql. Refusé tant qu'un arrêt a été indiqué « en route » ou « collecté » (historique à conserver).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.supplier_pickup_stops') is not null then
    execute 'select count(*) from public.supplier_pickup_stops where status <> ''pending''' into n;
    if n > 0 then raise exception 'Retour arrière refusé : des arrêts fournisseur ont été traités (rien n''a été modifié).'; end if;
  end if;
end $$;
drop trigger if exists a_guard_supplier_mission_departure on public.delivery_missions;
drop trigger if exists z_supplier_request_confirmed on public.supplier_requests;
drop function if exists ezial_private.guard_supplier_mission_departure();
drop function if exists ezial_private.trg_supplier_request_confirmed();
drop function if exists ezial_private.ensure_supplier_mission(uuid);
drop function if exists public.driver_mission_supplier_stops(uuid);
drop function if exists public.driver_supplier_stop_en_route(uuid);
drop function if exists public.driver_supplier_stop_picked_up(uuid);
drop table if exists public.supplier_pickup_stops;
commit;

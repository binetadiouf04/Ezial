-- Zones des livreurs (13 déc. 2026, demande de la personne).
-- Chaque livreur choisit (ou l'admin lui attribue) : Dakar Centre, Banlieue ou Tout Dakar.
-- Un livreur ne voit, ne reçoit en notification et ne peut accepter que les missions
-- dont l'adresse du client est dans sa zone. « Tout Dakar » (par défaut) voit tout.
-- Découpage (coordonnées de l'adresse du client) :
--   Banlieue : Guédiawaye (au nord de 14,765° et à l'est de -17,415°) et tout ce qui est
--              à l'est de -17,355° (Keur Massar, Malika, Yeumbeul, Mbao, Rufisque, Diamniadio…).
--   Dakar Centre : le reste, y compris Pikine et Thiaroye (choix de la personne).
--   Adresse sans coordonnées : visible par tous les livreurs.
-- Idempotent. Retour : livreurs-zones-retour.sql.

alter table public.profiles add column if not exists delivery_zone text not null default 'all';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_delivery_zone_check') then
    alter table public.profiles add constraint profiles_delivery_zone_check check (delivery_zone in ('all', 'centre', 'banlieue'));
  end if;
end $$;

create or replace function ezial_private.dakar_zone(p_lat numeric, p_lng numeric)
returns text language sql immutable set search_path = '' as $$
  select case when p_lat is null or p_lng is null then null
              when p_lng > -17.355 then 'banlieue'
              when p_lat >= 14.765 and p_lng > -17.415 then 'banlieue'
              else 'centre' end;
$$;

create or replace function public.driver_zone_allows(p_driver uuid, p_lat numeric, p_lng numeric)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.delivery_zone from public.profiles p where p.id = p_driver), 'all') = 'all'
      or ezial_private.dakar_zone(p_lat, p_lng) is null
      or ezial_private.dakar_zone(p_lat, p_lng) = (select p.delivery_zone from public.profiles p where p.id = p_driver);
$$;
revoke all on function public.driver_zone_allows(uuid, numeric, numeric) from public, anon;
grant execute on function public.driver_zone_allows(uuid, numeric, numeric) to authenticated;

-- Missions disponibles : filtrées par zone.
do $$
declare d text;
begin
  d := coalesce(pg_get_functiondef(to_regprocedure('public.driver_available_missions()')), '');
  if d <> '' and position('driver_zone_allows' in d) = 0 then
    d := replace(d, 'where dm.status = ''available'' and dm.driver_id is null',
      'where dm.status = ''available'' and dm.driver_id is null and public.driver_zone_allows(auth.uid(), o.delivery_latitude, o.delivery_longitude)');
    if position('driver_zone_allows' in d) = 0 then raise exception 'driver_available_missions : texte attendu introuvable'; end if;
    execute d;
  end if;

  d := coalesce(pg_get_functiondef(to_regprocedure('public.accept_delivery_mission(uuid)')), '');
  if d <> '' and position('driver_zone_allows' in d) = 0 then
    d := replace(d, 'where id = p_mission_id and driver_id is null and status = ''available''',
      'where id = p_mission_id and driver_id is null and status = ''available''
    and public.driver_zone_allows(auth.uid(), (select o.delivery_latitude from public.orders o where o.id = delivery_missions.order_id),
                                              (select o.delivery_longitude from public.orders o where o.id = delivery_missions.order_id))');
    if position('driver_zone_allows' in d) = 0 then raise exception 'accept_delivery_mission : texte attendu introuvable'; end if;
    execute d;
  end if;

  d := coalesce(pg_get_functiondef(to_regprocedure('public.notify_drivers_new_mission()')), '');
  if d <> '' and position('driver_zone_allows' in d) = 0 then
    d := replace(d, 'for v_driver in select id from public.profiles where role = ''driver'' and not is_suspended loop',
      'for v_driver in select id from public.profiles where role = ''driver'' and not is_suspended
      and public.driver_zone_allows(id, (select o.delivery_latitude from public.orders o where o.id = new.order_id),
                                        (select o.delivery_longitude from public.orders o where o.id = new.order_id)) loop');
    if position('driver_zone_allows' in d) = 0 then raise exception 'notify_drivers_new_mission : texte attendu introuvable'; end if;
    execute d;
  end if;
end $$;

drop policy if exists "Drivers can view available or own missions" on public.delivery_missions;
create policy "Drivers can view available or own missions" on public.delivery_missions for select to authenticated
  using (driver_id = (select auth.uid())
         or (status = 'available'
             and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false))
             and public.driver_zone_allows((select auth.uid()),
                   (select o.delivery_latitude from public.orders o where o.id = delivery_missions.order_id),
                   (select o.delivery_longitude from public.orders o where o.id = delivery_missions.order_id))));

-- Admin : choisir la zone d'un livreur.
create or replace function public.admin_set_driver_zone(p_driver_id uuid, p_zone text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Accès réservé à l''administration.' using errcode = '42501';
  end if;
  if p_zone not in ('all', 'centre', 'banlieue') then raise exception 'Zone inconnue.' using errcode = 'P0001'; end if;
  update public.profiles set delivery_zone = p_zone where id = p_driver_id and role = 'driver';
  if not found then raise exception 'Livreur introuvable.' using errcode = 'P0001'; end if;
end; $$;
revoke all on function public.admin_set_driver_zone(uuid, text) from public, anon;
grant execute on function public.admin_set_driver_zone(uuid, text) to authenticated;

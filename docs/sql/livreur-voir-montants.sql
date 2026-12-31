-- « Voir les montants » par livreur (demande de la personne, 30 déc. 2026) : l'administratrice choisit qui voit, sur chaque
-- livraison, son prix et le gain du livreur. Éteint par défaut ; allumé pour Pierre et Franck. Le solde (« Mes gains ») reste
-- visible pour tous : il sert à retirer son argent. Aucun montant n'est modifié. Idempotent.
create table if not exists ezial_private.driver_display_settings (
  driver_id uuid primary key references public.profiles(id) on delete cascade,
  show_amounts boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
revoke all on ezial_private.driver_display_settings from public, anon, authenticated;

-- Livreur : montants de ses livraisons et des livraisons qu'il peut accepter ; rien si l'administratrice ne l'a pas permis.
create or replace function public.driver_mission_amounts()
returns table (mission_id uuid, delivery_price integer, driver_gain integer)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.profiles p join ezial_private.driver_display_settings d on d.driver_id = p.id
                  where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false) and d.show_amounts) then return; end if;
  return query
    select dm.id, greatest(coalesce(o.delivery_fee, 0) + coalesce(o.urgent_fee, 0), 0)::integer, greatest(coalesce(dm.driver_earning, 0), 0)::integer
      from public.delivery_missions dm join public.orders o on o.id = dm.order_id
     where dm.driver_id = (select auth.uid()) or dm.id in (select a.mission_id from public.driver_available_missions() a);
end $$;

create or replace function public.admin_driver_shows_amounts(p_driver_id uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select d.show_amounts from ezial_private.driver_display_settings d where d.driver_id = p_driver_id), false);
end $$;

create or replace function public.admin_set_driver_shows_amounts(p_driver_id uuid, p_show boolean)
returns void language plpgsql security definer set search_path to '' as $$
begin
  perform ezial_private.assert_admin();
  if p_show is null or not exists (select 1 from public.profiles p where p.id = p_driver_id and p.role = 'driver'::public.user_role) then
    raise exception 'Livreur introuvable.' using errcode = 'P0001';
  end if;
  insert into ezial_private.driver_display_settings (driver_id, show_amounts, updated_by) values (p_driver_id, p_show, (select auth.uid()))
  on conflict (driver_id) do update set show_amounts = excluded.show_amounts, updated_at = now(), updated_by = excluded.updated_by;
end $$;

revoke all on function public.driver_mission_amounts() from public, anon;
revoke all on function public.admin_driver_shows_amounts(uuid) from public, anon;
revoke all on function public.admin_set_driver_shows_amounts(uuid, boolean) from public, anon;
grant execute on function public.driver_mission_amounts() to authenticated;
grant execute on function public.admin_driver_shows_amounts(uuid) to authenticated;
grant execute on function public.admin_set_driver_shows_amounts(uuid, boolean) to authenticated;

-- Pierre et Franck (choix de la personne). Un réglage déjà fait dans l'admin n'est jamais écrasé.
insert into ezial_private.driver_display_settings (driver_id, show_amounts)
select p.id, true from public.profiles p
 where p.role = 'driver'::public.user_role and p.id in ('f59ac978-a904-45cc-912c-10fcd14ce670', 'fd66883f-28ce-49a5-9865-538b99ecb631')
on conflict (driver_id) do nothing;

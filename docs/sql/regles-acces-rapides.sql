-- Règles d'accès rapides (audit du 28 déc. 2026).
--
-- Constat : lire les articles d'une commande obligeait la base à vérifier plus de 1 400 règles imbriquées (chaque règle
-- lisait une autre table, elle-même protégée par ses propres règles, etc.). Quand plusieurs écrans s'ouvraient en même
-- temps, les requêtes montaient à 5-10 s et certaines échouaient.
--
-- Principe : les listes « mes boutiques », « mes commandes », « mes courses » sont calculées une seule fois par requête
-- par de petites fonctions qui ne regardent que le compte connecté (auth.uid()). AUCUN droit ne change : qui voyait quoi
-- voit exactement la même chose (65 comptes + visiteur comparés avant / après ; 15,5 s -> 0,7 s pour l'ensemble). Retour : regles-acces-rapides-retour.sql.

create or replace function public.rls_my_shop_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(s.id), '{}'::uuid[]) from public.shops s where s.owner_id = (select auth.uid());
$$;

create or replace function public.rls_my_order_shop_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(os.id), '{}'::uuid[])
    from public.order_shops os join public.orders o on o.id = os.order_id
   where o.customer_id = (select auth.uid());
$$;

create or replace function public.rls_seller_order_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct os.order_id), '{}'::uuid[])
    from public.order_shops os join public.shops s on s.id = os.shop_id
   where s.owner_id = (select auth.uid());
$$;

create or replace function public.rls_seller_order_shop_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(os.id), '{}'::uuid[])
    from public.order_shops os join public.shops s on s.id = os.shop_id
   where s.owner_id = (select auth.uid());
$$;

create or replace function public.rls_driver_mission_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(dm.id), '{}'::uuid[]) from public.delivery_missions dm where dm.driver_id = (select auth.uid());
$$;

create or replace function public.rls_driver_order_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(dm.order_id), '{}'::uuid[]) from public.delivery_missions dm
   where dm.driver_id = (select auth.uid())
     and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role);
$$;

-- Courses libres visibles par ce livreur : mêmes conditions que la règle de delivery_missions (non suspendu, zone, réservation).
create or replace function public.rls_driver_open_mission_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(dm.id), '{}'::uuid[]) from public.delivery_missions dm
   where dm.status = 'available'
     and (dm.only_driver_id is null or dm.only_driver_id = (select auth.uid()))
     and exists (select 1 from public.profiles p
                  where p.id = (select auth.uid()) and p.role = 'driver'::public.user_role and not coalesce(p.is_suspended, false))
     and public.driver_mission_zone_ok(dm.order_id);
$$;

create or replace function public.rls_driver_shop_ids() returns uuid[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(distinct ds.shop_id), '{}'::uuid[])
    from public.delivery_stops ds join public.delivery_missions dm on dm.id = ds.mission_id
   where dm.driver_id = (select auth.uid()) and ds.shop_id is not null;
$$;

do $$ declare f text; begin
  foreach f in array array['rls_my_shop_ids','rls_my_order_shop_ids','rls_seller_order_ids','rls_seller_order_shop_ids',
                           'rls_driver_mission_ids','rls_driver_order_ids','rls_driver_open_mission_ids','rls_driver_shop_ids'] loop
    execute format('revoke all on function public.%I() from public', f);
    execute format('grant execute on function public.%I() to anon, authenticated, service_role', f);
  end loop;
end $$;

set local lock_timeout = '4s';

alter policy "sellers_select_orders_with_own_shop" on public.orders
  using (id = any ((select public.rls_seller_order_ids())::uuid[]) and not public.order_is_unpaid(id));
alter policy "drivers_select_orders_for_missions" on public.orders
  using (id = any ((select public.rls_driver_order_ids())::uuid[]));

alter policy "sellers_select_own_order_shops" on public.order_shops
  using (shop_id = any ((select public.rls_my_shop_ids())::uuid[]) and not public.order_is_unpaid(order_id));
alter policy "sellers_update_own_order_shops_status" on public.order_shops
  using (shop_id = any ((select public.rls_my_shop_ids())::uuid[]) and not public.order_is_unpaid(order_id))
  with check (shop_id = any ((select public.rls_my_shop_ids())::uuid[]) and not public.order_is_unpaid(order_id));

alter policy "order_items_select_own" on public.order_items
  using (order_shop_id = any ((select public.rls_my_order_shop_ids())::uuid[]));
alter policy "sellers_select_own_order_items" on public.order_items
  using (order_shop_id = any ((select public.rls_seller_order_shop_ids())::uuid[]) and not public.order_is_unpaid(order_id));

alter policy "Driver can view own mission stops" on public.delivery_stops
  using (mission_id = any ((select public.rls_driver_mission_ids())::uuid[]));
alter policy "drivers_select_available_mission_stops" on public.delivery_stops
  using (mission_id = any ((select public.rls_driver_open_mission_ids())::uuid[]));
alter policy "Driver can update own mission stops" on public.delivery_stops
  using (mission_id = any ((select public.rls_driver_mission_ids())::uuid[]));

alter policy "drivers_select_shops_of_own_missions" on public.shops
  using (id = any ((select public.rls_driver_shop_ids())::uuid[]));

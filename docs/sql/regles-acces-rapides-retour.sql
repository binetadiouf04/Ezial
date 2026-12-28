-- Retour arrière de regles-acces-rapides.sql : anciennes règles, à l'identique.
set local lock_timeout = '4s';
alter policy "sellers_select_orders_with_own_shop" on public.orders
  using (id in (select os.order_id from public.order_shops os join public.shops s on s.id = os.shop_id where s.owner_id = (select auth.uid())) and not public.order_is_unpaid(id));
alter policy "drivers_select_orders_for_missions" on public.orders
  using (exists (select 1 from public.delivery_missions dm join public.profiles p on p.id = (select auth.uid())
                  where dm.order_id = orders.id and dm.driver_id = (select auth.uid()) and p.role = 'driver'::public.user_role));
alter policy "sellers_select_own_order_shops" on public.order_shops
  using (shop_id in (select shops.id from public.shops where shops.owner_id = (select auth.uid())) and not public.order_is_unpaid(order_id));
alter policy "sellers_update_own_order_shops_status" on public.order_shops
  using (shop_id in (select shops.id from public.shops where shops.owner_id = (select auth.uid())) and not public.order_is_unpaid(order_id))
  with check (shop_id in (select shops.id from public.shops where shops.owner_id = (select auth.uid())) and not public.order_is_unpaid(order_id));
alter policy "order_items_select_own" on public.order_items
  using (exists (select 1 from public.order_shops os join public.orders o on o.id = os.order_id
                  where os.id = order_items.order_shop_id and o.customer_id = (select auth.uid())));
alter policy "sellers_select_own_order_items" on public.order_items
  using (order_shop_id in (select os.id from public.order_shops os join public.shops s on s.id = os.shop_id where s.owner_id = (select auth.uid())) and not public.order_is_unpaid(order_id));
alter policy "Driver can view own mission stops" on public.delivery_stops
  using (exists (select 1 from public.delivery_missions where delivery_missions.id = delivery_stops.mission_id and delivery_missions.driver_id = (select auth.uid())));
alter policy "drivers_select_available_mission_stops" on public.delivery_stops
  using (exists (select 1 from public.delivery_missions dm join public.profiles p on p.id = (select auth.uid())
                  where dm.id = delivery_stops.mission_id and dm.status = 'available' and (dm.only_driver_id is null or dm.only_driver_id = (select auth.uid()))
                    and p.role = 'driver'::public.user_role));
alter policy "Driver can update own mission stops" on public.delivery_stops
  using (exists (select 1 from public.delivery_missions where delivery_missions.id = delivery_stops.mission_id and delivery_missions.driver_id = (select auth.uid())));
alter policy "drivers_select_shops_of_own_missions" on public.shops
  using (exists (select 1 from public.delivery_stops ds join public.delivery_missions dm on dm.id = ds.mission_id
                  where ds.shop_id = shops.id and dm.driver_id = (select auth.uid())));
drop function if exists public.rls_my_shop_ids(), public.rls_my_order_shop_ids(), public.rls_seller_order_ids(), public.rls_seller_order_shop_ids(),
  public.rls_driver_mission_ids(), public.rls_driver_order_ids(), public.rls_driver_open_mission_ids(), public.rls_driver_shop_ids();

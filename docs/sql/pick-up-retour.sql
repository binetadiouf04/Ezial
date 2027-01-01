-- Retour arrière de docs/sql/pick-up.sql : retire le pick up (et son historique). Les primes déjà données restent dans le solde des livreurs.
-- Republier d'abord une version du site sans l'onglet « Pick up ».
drop function if exists public.driver_deposit_pickup(uuid), public.driver_pickup_stop_done(uuid), public.driver_accept_pickup(uuid), public.driver_pickups(),
  public.admin_close_pickup(uuid, text), public.admin_pickups(), public.admin_create_pickup(uuid, uuid, text, jsonb), public.admin_pickup_places(), ezial_private.pickup_stops(uuid, boolean);
drop table if exists public.driver_pickup_stops, public.driver_pickups;

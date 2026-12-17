-- Retour arrière de livreurs-lire-boutiques-missions.sql. Idempotent.
drop policy if exists drivers_select_shops_of_own_missions on public.shops;

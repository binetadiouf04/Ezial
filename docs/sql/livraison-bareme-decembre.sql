-- Nouveau barème de livraison à Dakar (13 déc. 2026, demande de la personne).
--   0 à 1,2 km : 500 FCFA ; jusqu'à 2 km : 800 FCFA ; au-delà : +100 FCFA par km
--   (proportionnel, arrondi au franc : 3 km = 900, 4 km = 1 000, 10 km = 1 600).
-- Remplace : 500 / 800 jusqu'à 2,5 km / +150 par km.
-- Le même barème est appliqué par src/shared/deliveryRoute.js (fonction calculate-delivery-fee).
-- Idempotent. Retour : livraison-bareme-decembre-retour.sql.

create or replace function ezial_private.delivery_fee_for_meters(p_meters numeric)
returns integer language sql immutable set search_path = '' as $$
  select case when p_meters is null or p_meters <= 0 then null
              when p_meters <= 1200 then 500
              when p_meters <= 2000 then 800
              else round(800 + (p_meters - 2000) * 100 / 1000.0)::integer end;
$$;

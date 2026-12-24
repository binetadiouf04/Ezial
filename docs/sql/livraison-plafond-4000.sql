-- Plafond des frais de livraison à Dakar : 4 000 FCFA maximum (demande de la personne, 24 déc. 2026).
--   0 à 1,2 km : 500 ; jusqu'à 2 km : 800 ; au-delà : +100 FCFA par km, jamais plus de 4 000 FCFA.
--   (le plafond est atteint à environ 34 km ; la livraison urgente de 500 FCFA reste en supplément.)
-- Le même barème est appliqué par src/shared/deliveryRoute.js (fonction calculate-delivery-fee).
-- Idempotent. Retour : livraison-plafond-4000-retour.sql.
create or replace function ezial_private.delivery_fee_for_meters(p_meters numeric)
returns integer language sql immutable set search_path = '' as $$
  select case when p_meters is null or p_meters <= 0 then null
              when p_meters <= 1200 then 500
              when p_meters <= 2000 then 800
              else least(4000, round(800 + (p_meters - 2000) * 100 / 1000.0)::integer) end;
$$;

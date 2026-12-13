-- Retour arrière de livraison-bareme-decembre.sql : ancien barème (500 / 800 jusqu'à 2,5 km / +150 par km), sans collecte.
create or replace function ezial_private.delivery_fee_for_meters(p_meters numeric)
returns integer language sql immutable set search_path = '' as $$
  select case when p_meters is null or p_meters <= 0 then null
              when p_meters <= 1200 then 500
              when p_meters <= 2500 then 800
              else round(800 + (p_meters - 2500) * 150 / 1000.0)::integer end;
$$;

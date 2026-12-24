-- Retour arrière : barème sans plafond (13 déc. 2026).
create or replace function ezial_private.delivery_fee_for_meters(p_meters numeric)
returns integer language sql immutable set search_path = '' as $$
  select case when p_meters is null or p_meters <= 0 then null
              when p_meters <= 1200 then 500
              when p_meters <= 2000 then 800
              else round(800 + (p_meters - 2000) * 100 / 1000.0)::integer end;
$$;

-- Moteur de tarification des livraisons : définitions EXACTES relues dans la base de production le 29 nov. 2026.
-- Versionnées ici pour que toute modification future (frais de collecte, points de collecte) parte du texte réel.
-- Rejouable : recrée les mêmes objets (aucun changement de comportement). Réglage actuel : 100 FCFA/km, minimum 800, maximum 4 000.
create table if not exists public.delivery_pricing_settings (
  id boolean primary key default true check (id),
  price_per_km numeric not null,
  minimum_fee numeric not null,
  maximum_fee numeric not null,
  updated_at timestamptz not null default now()
);
insert into public.delivery_pricing_settings (id, price_per_km, minimum_fee, maximum_fee) values (true, 100, 800, 4000) on conflict (id) do nothing;

CREATE OR REPLACE FUNCTION public.haversine_km(lat1 numeric, lng1 numeric, lat2 numeric, lng2 numeric)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
select 6371 * acos(
least(
1,
greatest(
-1,
cos(radians(lat1))
* cos(radians(lat2))
* cos(radians(lng2) - radians(lng1))
+ sin(radians(lat1))
* sin(radians(lat2))
)
)
);
$function$;

CREATE OR REPLACE FUNCTION public.calculate_delivery_fee(distance_km numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
v_settings public.delivery_pricing_settings;
v_fee numeric;
begin
if distance_km is null or distance_km < 0 then
raise exception 'Distance de livraison invalide.';
end if;

select *
into v_settings
from public.delivery_pricing_settings
where id = true;

if v_settings.id is null then
raise exception 'Paramètres de livraison introuvables.';
end if;

v_fee := round(
distance_km * v_settings.price_per_km
);

return least(
v_settings.maximum_fee,
greatest(
v_settings.minimum_fee,
v_fee
)
);
end;
$function$;

-- Retour arrière de livraison-itineraire-optimise.sql : rétablit create_order et calculate_delivery_fee d'avant
-- (définitions sauvegardées), retire le parcours livreur, les devis et le siège. Refusé si des commandes ont déjà
-- un itinéraire enregistré (leurs prix et arrêts doivent rester consultables).
begin;
do $$
declare n integer := 0; d text;
begin
  if to_regclass('public.order_delivery_routes') is not null then
    execute 'select count(*) from public.order_delivery_routes' into n;
  end if;
  if n > 0 then raise exception 'Retour arrière refusé : % commande(s) ont un itinéraire enregistré.', n; end if;
  if to_regclass('ezial_private.livraison_itineraire_sauvegarde') is not null then
    for d in select def from ezial_private.livraison_itineraire_sauvegarde order by name loop execute d; end loop;
  end if;
end $$;
drop function if exists public.driver_mission_route(uuid);
drop function if exists ezial_private.order_route_apply(uuid, jsonb, numeric, numeric);
drop table if exists public.order_delivery_routes;
drop table if exists public.delivery_route_quotes;
drop table if exists public.delivery_hub_settings;
drop table if exists ezial_private.livraison_itineraire_sauvegarde;
drop function if exists ezial_private.delivery_fee_for_meters(numeric);
commit;

-- Nouveau barème de livraison à Dakar (13 déc. 2026, demande de la personne).
--   0 à 1,2 km : 500 FCFA ; jusqu'à 2 km : 800 FCFA ; au-delà : +100 FCFA par km
--   (proportionnel, arrondi au franc : 3 km = 900, 4 km = 1 000, 10 km = 1 600).
--   Commande multi-boutiques (au moins 2 boutiques collectées) : +300 FCFA de collecte
--   (emballages), compris dans les frais de livraison du devis.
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

create or replace function ezial_private.multi_shop_collection_fee(p_shop_count integer)
returns integer language sql immutable set search_path = '' as $$
  select case when coalesce(p_shop_count, 0) > 1 then 300 else 0 end;
$$;

-- Nombre de boutiques distinctes collectées dans un devis (arrêts de collecte et siège).
create or replace function ezial_private.quote_shop_count(p_stops jsonb)
returns integer language sql immutable set search_path = '' as $$
  select count(distinct s.v)::integer
    from jsonb_array_elements(coalesce(p_stops, '[]'::jsonb)) st,
         jsonb_array_elements_text(coalesce(st->'shopIds', '[]'::jsonb)) s(v);
$$;
revoke all on function ezial_private.multi_shop_collection_fee(integer) from public;
revoke all on function ezial_private.quote_shop_count(jsonb) from public;

create or replace function ezial_private.order_route_apply(p_order_id uuid, p_payload jsonb, p_client_lat numeric, p_client_lng numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
declare q public.delivery_route_quotes; v_qid uuid; v_order_pts integer; v_match integer; v_quote_pts integer;
begin
  begin v_qid := nullif(p_payload->>'deliveryQuoteId', '')::uuid; exception when others then v_qid := null; end;
  if v_qid is null then
    raise exception 'Le prix de livraison reste à confirmer. Vérifiez l''adresse de livraison puis réessayez.' using errcode = 'P0001';
  end if;
  select * into q from public.delivery_route_quotes
   where id = v_qid and user_id = (select auth.uid()) and consumed_at is null for update;
  if q.id is null or q.expires_at < now() then
    raise exception 'Le prix de livraison a expiré ou reste à confirmer. Rechargez la page de commande pour le recalculer.' using errcode = 'P0001';
  end if;
  if abs(q.client_lat - p_client_lat) > 0.00002 or abs(q.client_lng - p_client_lng) > 0.00002 then
    raise exception 'L''adresse de livraison a changé : le prix de livraison doit être recalculé.' using errcode = 'P0001';
  end if;
  -- Mêmes adresses de collecte que le devis (à 2 m près), ni plus ni moins.
  select count(*) into v_order_pts from (
    select distinct round(cp.latitude, 5), round(cp.longitude, 5) from ezial_private.order_collection_points(p_order_id) cp) x;
  v_quote_pts := jsonb_array_length(q.pickup_points);
  select count(*) into v_match from (
    select distinct round(cp.latitude, 5) la, round(cp.longitude, 5) lo from ezial_private.order_collection_points(p_order_id) cp) x
   where exists (select 1 from jsonb_array_elements(q.pickup_points) p
                  where abs((p->>'lat')::numeric - x.la) <= 0.00002 and abs((p->>'lng')::numeric - x.lo) <= 0.00002);
  if v_order_pts = 0 or v_order_pts <> v_quote_pts or v_match <> v_order_pts then
    raise exception 'Le panier a changé : le prix de livraison doit être recalculé.' using errcode = 'P0001';
  end if;
  if q.fee_fcfa is distinct from ezial_private.delivery_fee_for_meters(q.total_meters) + ezial_private.multi_shop_collection_fee(ezial_private.quote_shop_count(q.stops)) then
    raise exception 'Le prix de livraison reste à confirmer.' using errcode = 'P0001';
  end if;

  update public.delivery_route_quotes set consumed_at = now(), order_id = p_order_id where id = q.id;
  insert into public.order_delivery_routes (order_id, quote_id, uses_hub, stops, total_meters, fee_fcfa)
  values (p_order_id, q.id, q.uses_hub, q.stops, q.total_meters, q.fee_fcfa);

  -- L'ordre des boutiques suit l'itinéraire retenu (arrêts du livreur, points de collecte).
  update public.order_shops os set route_sequence = r.rn
    from (select os2.id, row_number() over (order by coalesce(
            (select min((st->>'seq')::integer) from jsonb_array_elements(q.stops) st
              where (st->'shopIds') ? os2.shop_id::text), 1000), os2.route_sequence) as rn
            from public.order_shops os2 where os2.order_id = p_order_id) r
   where os.id = r.id;

  perform ezial_private.record_order_logistics(p_order_id, q.total_meters / 1000.0, q.fee_fcfa);
  return q.fee_fcfa;
end; $$;

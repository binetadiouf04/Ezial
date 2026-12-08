-- Ezial — itinéraire optimisé et prix de livraison unique pour les commandes multi-boutiques (demande de la personne, 8 déc. 2026).
-- Logique commune : src/shared/deliveryRoute.js (devis serveur calculate-delivery-fee, écran de commande, application livreur).
--  1. Siège Ezial (CICES Foire, cité des Magistrats, derrière le CFPT et les Impôts et Domaines) : public.delivery_hub_settings.
--     Coordonnées initiales = celles enregistrées pour Ezial Boutique (boutique officielle, stock au siège) ; modifiables.
--     hub_required = true : toute commande locale à plusieurs points de collecte passe par le siège.
--  2. Barème unique : ≤ 1,2 km → 500 ; ≤ 2,5 km → 800 ; au-delà 800 + (km − 2,5) × 150, arrondi au franc
--     (ezial_private.delivery_fee_for_meters ; calculate_delivery_fee l'applique aussi). Plus de forfait par boutique.
--  3. Devis : la fonction serveur calcule les distances routières (Google, sens réel), choisit l'ordre, enregistre le devis
--     (public.delivery_route_quotes, réservé au serveur). create_order n'accepte qu'un devis valide du même client, aux mêmes
--     adresses, non expiré ; sinon « le prix de livraison reste à confirmer » (jamais de tarif sur 0 km).
--  4. À la commande : ordre des arrêts, distances de chaque étape, distance totale et prix accepté enregistrés
--     (public.order_delivery_routes) ; l'ordre des boutiques suit l'itinéraire retenu.
--  5. Application livreur : public.driver_mission_route (arrêts numérotés, étapes, état de chaque collecte).
-- Circuit diaspora (Retrait GP) inchangé : create_order n'y calcule pas de livraison locale.
-- Retour : livraison-itineraire-optimise-retour.sql.
begin;

-- ── 0. Sauvegarde des définitions remplacées (pour le retour arrière) ──────────
create table if not exists ezial_private.livraison_itineraire_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.livraison_itineraire_sauvegarde from public, anon, authenticated;
insert into ezial_private.livraison_itineraire_sauvegarde (name, def)
select 'create_order', pg_get_functiondef('public.create_order(jsonb)'::regprocedure)
 where position('order_route_apply' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) = 0
on conflict (name) do nothing;
insert into ezial_private.livraison_itineraire_sauvegarde (name, def)
select 'calculate_delivery_fee', pg_get_functiondef('public.calculate_delivery_fee(numeric)'::regprocedure)
 where position('delivery_fee_for_meters' in pg_get_functiondef('public.calculate_delivery_fee(numeric)'::regprocedure)) = 0
on conflict (name) do nothing;

-- ── 1. Siège ────────────────────────────────────────────────────────────────
create table if not exists public.delivery_hub_settings (
  id boolean primary key default true check (id),
  name text not null default 'Siège Ezial',
  address_text text not null default 'CICES Foire, cité des Magistrats, derrière le CFPT et les Impôts et Domaines, Dakar',
  latitude numeric not null check (latitude between -90 and 90),
  longitude numeric not null check (longitude between -180 and 180),
  hub_required boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.delivery_hub_settings enable row level security;
revoke all on table public.delivery_hub_settings from public, anon, authenticated;
insert into public.delivery_hub_settings (id, latitude, longitude)
select true, s.latitude, s.longitude from public.shops s
 where coalesce(s.is_official, false) and s.latitude is not null and s.longitude is not null
 order by s.id limit 1
on conflict (id) do nothing;

-- ── 2. Barème ───────────────────────────────────────────────────────────────
create or replace function ezial_private.delivery_fee_for_meters(p_meters numeric) returns integer
language sql immutable set search_path = '' as $$
  select case when p_meters is null or p_meters <= 0 then null
              when p_meters <= 1200 then 500
              when p_meters <= 2500 then 800
              else round(800 + (p_meters - 2500) * 150 / 1000.0)::integer end;
$$;
revoke all on function ezial_private.delivery_fee_for_meters(numeric) from public, anon, authenticated;

-- Même nom de paramètre que la version existante (CREATE OR REPLACE ne peut pas le renommer).
do $cdf$
declare n text := coalesce((select proargnames[1] from pg_proc where oid = 'public.calculate_delivery_fee(numeric)'::regprocedure), 'distance_km');
begin
  execute format($f$create or replace function public.calculate_delivery_fee(%I numeric) returns numeric
language plpgsql stable security definer set search_path = '' as $b$
declare v integer;
begin
  v := ezial_private.delivery_fee_for_meters($1 * 1000);
  if v is null then raise exception 'Distance de livraison invalide.'; end if;
  return v;
end; $b$;$f$, n);
end $cdf$;

-- ── 3. Devis (écrits par la fonction serveur, lus par create_order) ─────────
create table if not exists public.delivery_route_quotes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  client_lat numeric not null,
  client_lng numeric not null,
  pickup_points jsonb not null,         -- [{lat,lng}] : toutes les adresses de collecte distinctes (siège compris)
  uses_hub boolean not null,
  stops jsonb not null,                 -- arrêts retenus (src/shared/deliveryRoute.js)
  total_meters integer not null check (total_meters > 0),
  fee_fcfa integer not null check (fee_fcfa > 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '45 minutes',
  order_id uuid,
  consumed_at timestamptz
);
create index if not exists delivery_route_quotes_user_idx on public.delivery_route_quotes (user_id, created_at desc);
alter table public.delivery_route_quotes enable row level security;
revoke all on table public.delivery_route_quotes from public, anon, authenticated;

create table if not exists public.order_delivery_routes (
  order_id uuid primary key references public.orders(id) on delete cascade,
  quote_id uuid,
  uses_hub boolean not null,
  stops jsonb not null,
  total_meters integer not null check (total_meters > 0),
  fee_fcfa integer not null check (fee_fcfa > 0),
  created_at timestamptz not null default now()
);
alter table public.order_delivery_routes enable row level security;
revoke all on table public.order_delivery_routes from public, anon, authenticated;

-- Applique le devis à la commande en cours de création (appelée par create_order uniquement).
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
  if q.fee_fcfa is distinct from ezial_private.delivery_fee_for_meters(q.total_meters) then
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
revoke all on function ezial_private.order_route_apply(uuid, jsonb, numeric, numeric) from public, anon, authenticated;

-- ── 4. create_order : le prix vient du devis (remplacement de texte, repères contrôlés) ─
do $patch$
declare v_def text; v_new text;
  v_pat text := 'if jsonb_typeof\(payload->''routeDistanceKm''\) = ''number'' then.*?perform ezial_private\.record_order_logistics\(v_order\.id, v_distance_km, v_delivery_fee\);';
  v_rep text := E'v_delivery_fee := ezial_private.order_route_apply(v_order.id, payload, v_client_lat, v_client_lng);';
begin
  v_def := replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), E'\r', '');
  if position('order_route_apply' in v_def) > 0 then return; end if;   -- déjà appliquée
  if (select count(*) from regexp_matches(v_def, v_pat, 'g')) <> 1 then
    raise exception 'create_order a changé : repères du calcul de livraison introuvables. Rien n''a été modifié.';
  end if;
  v_new := regexp_replace(v_def, v_pat, replace(v_rep, '\', '\\'));
  execute v_new;
end $patch$;

-- ── 5. Parcours du livreur ──────────────────────────────────────────────────
create or replace function public.driver_mission_route(p_mission_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.delivery_missions; r public.order_delivery_routes; h public.delivery_hub_settings; v_uid uuid := (select auth.uid());
begin
  select * into m from public.delivery_missions where id = p_mission_id;
  if m.id is null or v_uid is null or not (m.driver_id = v_uid or ezial_private.is_ops_admin(v_uid)) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  select * into r from public.order_delivery_routes where order_id = m.order_id;
  if r.order_id is null then return null; end if;   -- commande antérieure : affichage habituel
  select * into h from public.delivery_hub_settings where id;
  return jsonb_build_object(
    'usesHub', r.uses_hub, 'totalMeters', r.total_meters,
    'hub', case when r.uses_hub then jsonb_build_object('name', h.name, 'address', h.address_text) end,
    'stops', (select jsonb_agg(st || jsonb_build_object(
        'done', case st->>'kind'
          when 'client' then m.status = 'delivered'
          when 'hub' then m.status in ('out_for_delivery', 'delivered')
          else (not exists (select 1 from public.delivery_stops ds where ds.mission_id = m.id
                              and (st->'shopIds') ? ds.shop_id::text and ds.status <> 'picked_up')
                and not exists (select 1 from public.supplier_pickup_stops sp where sp.mission_id = m.id
                              and (st->'supplierIds') ? sp.supplier_id::text and sp.status <> 'picked_up')) end,
        'ready', case when st->>'kind' = 'pickup' then not exists (
            select 1 from public.order_shops os where os.order_id = m.order_id and (st->'shopIds') ? os.shop_id::text
               and os.status not in ('ready', 'picked_up', 'delivered')) else true end)
      order by (st->>'seq')::integer) from jsonb_array_elements(r.stops) st));
end; $$;
revoke all on function public.driver_mission_route(uuid) from public, anon;
grant execute on function public.driver_mission_route(uuid) to authenticated;

commit;

-- Vérification (toutes les lignes à true) :
select 'barème 1,2 / 2,5 / 4 / 10 km' controle,
       ezial_private.delivery_fee_for_meters(1200) = 500 and ezial_private.delivery_fee_for_meters(1201) = 800
       and ezial_private.delivery_fee_for_meters(2500) = 800 and ezial_private.delivery_fee_for_meters(4000) = 1025
       and ezial_private.delivery_fee_for_meters(10000) = 1925 and ezial_private.delivery_fee_for_meters(0) is null ok
union all select 'siège enregistré', exists (select 1 from public.delivery_hub_settings)
union all select 'create_order utilise le devis', position('order_route_apply' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) > 0;

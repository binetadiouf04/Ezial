-- ============================================================================
-- Ezial International — « Retrait GP » (expédition groupée, retrait dans une ville desservie). DÉSACTIVÉ.
--
-- Rien n'est visible des clients tant que international_settings.enabled = false (seuls les comptes testeurs de
-- paiement voient l'offre, et seulement si le paiement par carte leur est ouvert). Activation refusée tant que la carte
-- n'est pas active en production et qu'aucune ville active n'a de point de retrait confirmé.
--
-- Principe : une commande « Retrait GP » est une commande normale (create_order : prix, stock, promotions, commissions,
-- parts vendeurs, versements inchangés) avec :
--   * des parts « delivery » (les vendeurs préparent comme d'habitude ; versables dès « prête », règle existante),
--     mais SANS mission de livreur ni frais de livraison Dakar (drapeau transactionnel ezial.intl_order) ;
--   * un forfait d'expédition par pays (15 € pour la France, converti au taux fixe 1 € = 655,957 FCFA ; encaissé en FCFA) ;
--   * paiement par carte obligatoire (paiement en ligne requis, règles carte existantes) ;
--   * une ligne international_shipments : destination, point de retrait, destinataire, statut, poids, lot.
-- La collecte, le groupage et l'expédition sont gérés à la main dans Ezial Admin (Livraisons → International).
--
-- Modifications de fonctions existantes (remplacement de texte, une occurrence exacte, sinon rien n'est modifié) :
--   create_order (2 conditions), ensure_delivery_mission et ensure_supplier_mission (aucune mission pour l'international).
-- Retour arrière : international-1-retrait-gp-retour.sql. Une seule transaction.
-- ============================================================================
begin;

-- 1. Réglages, destinations, points de retrait ---------------------------------------------------------------
create table if not exists public.international_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.international_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.intl_countries (
  code text primary key check (code ~ '^[A-Z]{2}$'),
  name text not null,
  enabled boolean not null default false,
  fee_eur numeric(8,2) not null check (fee_eur > 0 and fee_eur <= 1000),
  -- Parité fixe franc CFA / euro : 1 € = 655,957 FCFA. Le client paie en FCFA (devise acceptée par Bictorys : XOF).
  fee_xof integer generated always as (round(fee_eur * 655.957)::integer) stored,
  min_days integer check (min_days is null or min_days between 1 and 90),
  max_days integer check (max_days is null or (max_days between 1 and 90)),
  partner_name text,           -- interne, jamais affiché aux clients
  sort integer not null default 0,
  updated_at timestamptz not null default now(),
  check (min_days is null or max_days is null or min_days <= max_days)
);

create table if not exists public.intl_cities (
  id uuid primary key default gen_random_uuid(),
  country_code text not null references public.intl_countries(code),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  enabled boolean not null default false,
  sort integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (country_code, name)
);

create table if not exists public.intl_pickup_points (
  id uuid primary key default gen_random_uuid(),
  city_id uuid not null references public.intl_cities(id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  address text,
  postal_code text,
  phone text,
  hours text,
  instructions text,
  enabled boolean not null default false,   -- proposé aux clients seulement s'il est actif (point confirmé)
  updated_at timestamptz not null default now()
);

-- 2. Éligibilité des produits ------------------------------------------------------------------------------------
create table if not exists public.intl_category_rules (
  category text not null,
  subcategory text not null default '',
  eligible boolean not null,
  note text,
  primary key (category, subcategory)
);
create table if not exists public.intl_product_rules (
  product_id uuid primary key references public.products(id) on delete cascade,
  eligible boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create or replace function ezial_private.intl_product_eligible(p_product_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.eligible from public.intl_product_rules r where r.product_id = p.id),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = coalesce(p.subcategory, '') and r.subcategory <> ''),
    (select r.eligible from public.intl_category_rules r where r.category = p.category and r.subcategory = ''),
    false)
  from public.products p where p.id = p_product_id;
$$;

-- 3. Lots et expéditions -------------------------------------------------------------------------------------------
create table if not exists public.intl_batches (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  city_id uuid not null references public.intl_cities(id),
  status text not null default 'open' check (status in ('open', 'handed_over', 'in_transit', 'available', 'closed')),
  departure_date date,
  carrier_reference text,
  transport_cost_xof integer check (transport_cost_xof is null or transport_cost_xof >= 0),   -- payé au GP
  handling_cost_xof integer check (handling_cost_xof is null or handling_cost_xof >= 0),      -- collecte, sacs, étiquettes
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now()
);

create table if not exists public.international_shipments (
  order_id uuid primary key references public.orders(id),
  country_code text not null references public.intl_countries(code),
  city_id uuid not null references public.intl_cities(id),
  pickup_point_id uuid references public.intl_pickup_points(id),
  recipient_name text not null,
  recipient_phone text not null check (recipient_phone ~ '^\+[1-9][0-9]{6,14}$'),
  fee_eur numeric(8,2) not null,
  fee_xof integer not null,
  min_days integer,
  max_days integer,
  status text not null default 'collecting' check (status in ('collecting', 'handed_over', 'in_transit', 'available', 'picked_up')),
  incident text check (incident is null or incident in ('delayed', 'lost', 'damaged', 'unclaimed')),
  batch_id uuid references public.intl_batches(id),
  weight_grams integer check (weight_grams is null or weight_grams between 1 and 100000),
  buyer_country text,
  buyer_city text,
  buyer_address text,
  buyer_postal_code text,
  status_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists international_shipments_batch_idx on public.international_shipments (batch_id);
create index if not exists international_shipments_status_idx on public.international_shipments (status, city_id);

create table if not exists public.intl_shipment_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id),
  status text,
  incident text,
  note text,
  actor uuid,
  created_at timestamptz not null default now()
);
create index if not exists intl_shipment_events_order_idx on public.intl_shipment_events (order_id, created_at);

-- Droits : lecture admin seulement ; le client passe par des fonctions dédiées. Aucune écriture directe.
do $$
declare t text;
begin
  foreach t in array array['international_settings', 'intl_countries', 'intl_cities', 'intl_pickup_points', 'intl_category_rules',
                           'intl_product_rules', 'intl_batches', 'international_shipments', 'intl_shipment_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))', t || '_admin_select', t);
  end loop;
end $$;

-- 4. Données initiales (décisions de l'entreprise ; villes et points à confirmer : tout reste inactif) --------------
insert into public.intl_countries (code, name, enabled, fee_eur, min_days, max_days, partner_name, sort)
values ('FR', 'France', false, 15, 3, 7, 'Yóbbal GP (partenariat à confirmer)', 1)
on conflict (code) do nothing;
insert into public.intl_cities (country_code, name, enabled, sort)
select 'FR', v.name, false, v.sort from (values ('Paris', 1), ('Lyon', 2), ('Grenoble', 3), ('Tours', 4), ('Metz', 5), ('Strasbourg', 6), ('Bordeaux', 7), ('Poitiers', 8)) v(name, sort)
on conflict (country_code, name) do nothing;
insert into public.intl_category_rules (category, subcategory, eligible, note) values
  ('vetements', '', true, null), ('chaussures', '', true, null), ('sacs', '', true, null), ('tissus', '', true, null),
  ('bijoux', '', true, 'Sous réserve des restrictions du transporteur'),
  ('beaute', '', false, 'Cosmétiques exclus'), ('parfums', '', false, 'Parfums et encens exclus')
on conflict (category, subcategory) do nothing;

-- 5. Ouverture de l'offre --------------------------------------------------------------------------------------------
-- Proposée si : paiement par carte ouvert à ce client ET (offre activée OU compte testeur de paiement).
create or replace function ezial_private.intl_open(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and ezial_private.card_payment_open(p_user)
     and (coalesce((select s.enabled from public.international_settings s where s.id), false) or ezial_private.is_payment_tester(p_user));
$$;

create or replace function ezial_private.intl_destinations(p_admin boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'code', c.code, 'name', c.name, 'feeEur', c.fee_eur, 'feeXof', c.fee_xof, 'minDays', c.min_days, 'maxDays', c.max_days,
      'cities', coalesce((select jsonb_agg(jsonb_build_object('id', ci.id, 'name', ci.name,
          'pickupPoints', coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name, 'address', pp.address,
              'postalCode', pp.postal_code, 'hours', pp.hours, 'instructions', pp.instructions) order by pp.name)
            from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled), '[]'::jsonb)) order by ci.sort, ci.name)
        from public.intl_cities ci where ci.country_code = c.code and ci.enabled
          and exists (select 1 from public.intl_pickup_points pp where pp.city_id = ci.id and pp.enabled)), '[]'::jsonb))
      order by c.sort, c.name), '[]'::jsonb)
  from public.intl_countries c where c.enabled;
$$;

-- Checkout : offre pour le client connecté (destinations actives seulement, avec au moins un point de retrait actif).
create or replace function public.international_offer() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if not ezial_private.intl_open(v_uid) then return jsonb_build_object('available', false); end if;
  return jsonb_build_object('available', true, 'countries', ezial_private.intl_destinations(false));
end; $$;

-- Page publique « Retrait GP » : contenu seulement quand l'offre est activée pour tous.
create or replace function public.international_public_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when coalesce((select s.enabled from public.international_settings s where s.id), false)
              then jsonb_build_object('enabled', true, 'countries', ezial_private.intl_destinations(false),
                     'categories', coalesce((select jsonb_agg(jsonb_build_object('category', r.category, 'subcategory', r.subcategory, 'eligible', r.eligible, 'note', r.note))
                                             from public.intl_category_rules r), '[]'::jsonb))
              else jsonb_build_object('enabled', false) end;
$$;

-- Panier : éligibilité de chaque produit.
create or replace function public.international_cart_check(p_product_ids uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.id::text, ezial_private.intl_product_eligible(x.id)), '{}'::jsonb)
    from (select distinct unnest(p_product_ids[1:200]) as id) x where exists (select 1 from public.products p where p.id = x.id);
$$;

-- 6. create_order : drapeau « commande internationale » (pas de coordonnées ni de frais de livraison Dakar) ------------
do $patch$
declare v_def text; v_n int;
  m1 text := 'v_urgent_fee integer := 0; -- livraison urgente';
  r1 text := E'v_urgent_fee integer := 0; -- livraison urgente\nv_intl boolean := coalesce(current_setting(''ezial.intl_order'', true), '''') = ''on''; -- Retrait GP (international-1-retrait-gp.sql)';
  m2 text := E'if v_needs_delivery then\nv_client_lat';
  r2 text := E'if v_needs_delivery and not v_intl then\nv_client_lat';
  m3 text := E'if v_needs_delivery then\n\nfor v_route_shop';
  r3 text := E'if v_needs_delivery and not v_intl then\n\nfor v_route_shop';
begin
  v_def := replace(pg_get_functiondef('public.create_order(jsonb)'::regprocedure), E'\r', '');
  if position('international-1-retrait-gp' in v_def) > 0 then return; end if;
  foreach m1 in array array[m1, m2, m3] loop
    v_n := (length(v_def) - length(replace(v_def, m1, ''))) / length(m1);
    if v_n <> 1 then raise exception 'create_order a changé (repère trouvé % fois) : rien n''a été modifié.', v_n; end if;
  end loop;
  m1 := 'v_urgent_fee integer := 0; -- livraison urgente';
  v_def := replace(replace(replace(v_def, m1, r1), m2, r2), m3, r3);
  execute v_def;
end $patch$;

-- Aucune mission de livreur pour une commande internationale (collecte gérée par Ezial depuis l'Admin).
do $patch$
declare v_def text; f text; v_n int;
  m text := 'perform 1 from public.orders where id = p_order_id for update;';
  r text := E'perform 1 from public.orders where id = p_order_id for update;\n  if exists (select 1 from public.international_shipments s where s.order_id = p_order_id) then return null; end if; -- Retrait GP (international-1-retrait-gp.sql)';
begin
  foreach f in array array['ezial_private.ensure_delivery_mission(uuid)', 'ezial_private.ensure_supplier_mission(uuid)'] loop
    if to_regprocedure(f) is null then continue; end if;
    v_def := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    if position('international-1-retrait-gp' in v_def) > 0 then continue; end if;
    v_n := (length(v_def) - length(replace(v_def, m, ''))) / length(m);
    if v_n <> 1 then raise exception '% a changé (repère trouvé % fois) : rien n''a été modifié.', f, v_n; end if;
    execute replace(v_def, m, r);
  end loop;
end $patch$;

-- 7. Création d'une commande « Retrait GP » -------------------------------------------------------------------------
create or replace function public.create_international_order(payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_city public.intl_cities; v_country public.intl_countries; v_point public.intl_pickup_points;
  v_phone text := btrim(coalesce(payload->>'recipientPhone', ''));
  v_name text := btrim(coalesce(payload->>'recipientName', ''));
  v_bad text; v_shops jsonb := '{}'::jsonb; v_res jsonb; v_order public.orders; v_items jsonb := coalesce(payload->'items', '[]'::jsonb);
begin
  if v_uid is null then raise exception 'Connectez-vous pour commander.' using errcode = 'P0001'; end if;
  if not ezial_private.intl_open(v_uid) then raise exception 'Le retrait GP n''est pas disponible pour le moment.' using errcode = 'P0001'; end if;
  select * into v_city from public.intl_cities where id = nullif(payload->>'cityId', '')::uuid and enabled;
  if v_city.id is null then raise exception 'Cette ville n''est pas desservie.' using errcode = 'P0001'; end if;
  select * into v_country from public.intl_countries where code = v_city.country_code and enabled;
  if v_country.code is null then raise exception 'Ce pays n''est pas desservi.' using errcode = 'P0001'; end if;
  select * into v_point from public.intl_pickup_points where id = nullif(payload->>'pickupPointId', '')::uuid and city_id = v_city.id and enabled;
  if v_point.id is null then raise exception 'Choisissez un point de retrait.' using errcode = 'P0001'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then raise exception 'Nom de la personne qui récupère la commande invalide.' using errcode = 'P0001'; end if;
  if v_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'Numéro de téléphone du destinataire invalide (indicatif international).' using errcode = 'P0001'; end if;
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then raise exception 'Le panier est vide.' using errcode = 'P0001'; end if;

  -- Éligibilité : chaque article doit être expédiable.
  select string_agg(distinct p.name, ', ') into v_bad
    from jsonb_array_elements(v_items) it join public.products p on p.id = nullif(it->>'productId', '')::uuid
   where not ezial_private.intl_product_eligible(p.id);
  if v_bad is not null then raise exception 'Non expédiable à l''international : %.', v_bad using errcode = 'P0001'; end if;

  -- Toutes les boutiques préparent pour une collecte Ezial (« delivery »), sans frais ni mission Dakar.
  select coalesce(jsonb_object_agg(x.shop_id::text, jsonb_build_object('type', 'delivery')), '{}'::jsonb) into v_shops
    from (select distinct p.shop_id from jsonb_array_elements(v_items) it join public.products p on p.id = nullif(it->>'productId', '')::uuid) x;

  perform set_config('ezial.intl_order', 'on', true);
  v_res := public.create_order(
    (payload - 'latitude' - 'longitude' - 'routeDistanceKm' - 'urgentDelivery' - 'preferredDeliveryDate' - 'preferredDeliverySlot'
             - 'isGift' - 'giftWrap' - 'giftRecipientName' - 'giftRecipientPhone' - 'giftMessage' - 'deliveryNotes' - 'neighborhood')
    || jsonb_build_object('paymentMethod', 'card', 'shopFulfillments', v_shops,
         'deliveryAddress', 'Retrait GP — ' || v_point.name || ', ' || v_city.name || ' (' || v_country.name || ')'));
  perform set_config('ezial.intl_order', '', true);

  insert into public.international_shipments (order_id, country_code, city_id, pickup_point_id, recipient_name, recipient_phone,
    fee_eur, fee_xof, min_days, max_days, buyer_country, buyer_city, buyer_address, buyer_postal_code)
  values ((v_res->'order'->>'id')::uuid, v_country.code, v_city.id, v_point.id, v_name, v_phone, v_country.fee_eur, v_country.fee_xof,
    v_country.min_days, v_country.max_days,
    nullif(left(btrim(coalesce(payload->'buyerResidence'->>'country', '')), 80), ''), nullif(left(btrim(coalesce(payload->'buyerResidence'->>'city', '')), 80), ''),
    nullif(left(btrim(coalesce(payload->'buyerResidence'->>'address', '')), 200), ''), nullif(left(btrim(coalesce(payload->'buyerResidence'->>'postalCode', '')), 20), ''));

  update public.orders set delivery_fee = v_country.fee_xof, total_amount = total_amount + v_country.fee_xof, updated_at = now()
   where id = (v_res->'order'->>'id')::uuid returning * into v_order;
  insert into public.intl_shipment_events (order_id, status, actor) values (v_order.id, 'collecting', v_uid);
  return v_res || jsonb_build_object('order', to_jsonb(v_order), 'international', jsonb_build_object(
    'country', v_country.name, 'city', v_city.name, 'pickupPoint', v_point.name, 'feeEur', v_country.fee_eur, 'feeXof', v_country.fee_xof,
    'minDays', v_country.min_days, 'maxDays', v_country.max_days));
end; $$;

-- Suivi client (sa commande seulement ; jamais de lot, coût, partenaire ni note interne).
create or replace function public.my_international_shipment(p_order_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', s.status, 'incident', s.incident, 'statusAt', s.status_at,
    'country', c.name, 'city', ci.name, 'feeEur', s.fee_eur, 'feeXof', s.fee_xof, 'minDays', s.min_days, 'maxDays', s.max_days,
    'recipientName', s.recipient_name, 'recipientPhone', s.recipient_phone,
    'pickupPoint', case when pp.id is null then null else jsonb_build_object('name', pp.name, 'address', pp.address, 'postalCode', pp.postal_code, 'hours', pp.hours, 'instructions', pp.instructions) end,
    'readyToShip', not exists (select 1 from public.order_shops os where os.order_id = o.id and os.status not in ('ready', 'cancelled')),
    'history', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'incident', e.incident, 'at', e.created_at) order by e.created_at)
                          from public.intl_shipment_events e where e.order_id = o.id), '[]'::jsonb))
    from public.orders o join public.international_shipments s on s.order_id = o.id
    join public.intl_countries c on c.code = s.country_code join public.intl_cities ci on ci.id = s.city_id
    left join public.intl_pickup_points pp on pp.id = s.pickup_point_id
   where o.id = p_order_id and o.customer_id = (select auth.uid());
$$;

-- 8. Ezial Admin ------------------------------------------------------------------------------------------------------
create or replace function public.admin_intl_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return jsonb_build_object(
    'enabled', (select enabled from public.international_settings where id),
    'cardLive', coalesce((select s.enabled and s.api_ready and s.api_environment = 'live' from public.card_payment_settings s where s.id), false),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'enabled', c.enabled, 'feeEur', c.fee_eur, 'feeXof', c.fee_xof,
        'minDays', c.min_days, 'maxDays', c.max_days, 'partnerName', c.partner_name,
        'cities', coalesce((select jsonb_agg(jsonb_build_object('id', ci.id, 'name', ci.name, 'enabled', ci.enabled,
            'points', coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name, 'address', pp.address, 'postalCode', pp.postal_code,
                'phone', pp.phone, 'hours', pp.hours, 'instructions', pp.instructions, 'enabled', pp.enabled) order by pp.name)
              from public.intl_pickup_points pp where pp.city_id = ci.id), '[]'::jsonb)) order by ci.sort, ci.name)
          from public.intl_cities ci where ci.country_code = c.code), '[]'::jsonb)) order by c.sort, c.name)
      from public.intl_countries c), '[]'::jsonb),
    'categoryRules', coalesce((select jsonb_agg(jsonb_build_object('category', r.category, 'subcategory', r.subcategory, 'eligible', r.eligible, 'note', r.note) order by r.category, r.subcategory)
      from public.intl_category_rules r), '[]'::jsonb),
    'productRules', coalesce((select jsonb_agg(jsonb_build_object('productId', r.product_id, 'eligible', r.eligible, 'name', p.name, 'reference', p.reference) order by p.name)
      from public.intl_product_rules r join public.products p on p.id = r.product_id), '[]'::jsonb));
end; $$;

-- Enregistrement des réglages (un seul point d'entrée : settings, country, city, point, category_rule, product_rule).
create or replace function public.admin_intl_save(p_kind text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_uid uuid := (select auth.uid()); v_ref text; v_product uuid;
begin
  perform ezial_private.assert_admin();
  if p_kind = 'settings' then
    if coalesce((p_data->>'enabled')::boolean, false) then
      if not coalesce((select s.enabled and s.api_ready and s.api_environment = 'live' from public.card_payment_settings s where s.id), false) then
        raise exception 'Activation impossible : le paiement par carte doit d''abord être actif en production.' using errcode = 'P0001';
      end if;
      if not exists (select 1 from public.intl_countries c join public.intl_cities ci on ci.country_code = c.code join public.intl_pickup_points pp on pp.city_id = ci.id
                      where c.enabled and ci.enabled and pp.enabled) then
        raise exception 'Activation impossible : aucune ville active avec un point de retrait actif.' using errcode = 'P0001';
      end if;
    end if;
    update public.international_settings set enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now(), updated_by = v_uid where id;
  elsif p_kind = 'country' then
    insert into public.intl_countries (code, name, enabled, fee_eur, min_days, max_days, partner_name)
    values (upper(p_data->>'code'), btrim(p_data->>'name'), coalesce((p_data->>'enabled')::boolean, false), (p_data->>'feeEur')::numeric,
            nullif(p_data->>'minDays', '')::int, nullif(p_data->>'maxDays', '')::int, nullif(btrim(coalesce(p_data->>'partnerName', '')), ''))
    on conflict (code) do update set name = excluded.name, enabled = excluded.enabled, fee_eur = excluded.fee_eur, min_days = excluded.min_days,
      max_days = excluded.max_days, partner_name = excluded.partner_name, updated_at = now();
  elsif p_kind = 'city' then
    if nullif(p_data->>'id', '') is null then
      insert into public.intl_cities (country_code, name, enabled) values (upper(p_data->>'countryCode'), btrim(p_data->>'name'), coalesce((p_data->>'enabled')::boolean, false)) returning id into v_id;
    else
      update public.intl_cities set name = coalesce(nullif(btrim(coalesce(p_data->>'name', '')), ''), name), enabled = coalesce((p_data->>'enabled')::boolean, enabled), updated_at = now()
       where id = (p_data->>'id')::uuid returning id into v_id;
    end if;
  elsif p_kind = 'point' then
    if coalesce((p_data->>'delete')::boolean, false) then
      if exists (select 1 from public.international_shipments s where s.pickup_point_id = (p_data->>'id')::uuid) then
        update public.intl_pickup_points set enabled = false, updated_at = now() where id = (p_data->>'id')::uuid;
      else
        delete from public.intl_pickup_points where id = (p_data->>'id')::uuid;
      end if;
      return jsonb_build_object('ok', true);
    end if;
    if nullif(p_data->>'id', '') is null then
      insert into public.intl_pickup_points (city_id, name, address, postal_code, phone, hours, instructions, enabled)
      values ((p_data->>'cityId')::uuid, btrim(p_data->>'name'), nullif(btrim(coalesce(p_data->>'address', '')), ''), nullif(btrim(coalesce(p_data->>'postalCode', '')), ''),
              nullif(btrim(coalesce(p_data->>'phone', '')), ''), nullif(btrim(coalesce(p_data->>'hours', '')), ''), nullif(btrim(coalesce(p_data->>'instructions', '')), ''),
              coalesce((p_data->>'enabled')::boolean, false)) returning id into v_id;
    else
      update public.intl_pickup_points set name = btrim(p_data->>'name'), address = nullif(btrim(coalesce(p_data->>'address', '')), ''),
        postal_code = nullif(btrim(coalesce(p_data->>'postalCode', '')), ''), phone = nullif(btrim(coalesce(p_data->>'phone', '')), ''),
        hours = nullif(btrim(coalesce(p_data->>'hours', '')), ''), instructions = nullif(btrim(coalesce(p_data->>'instructions', '')), ''),
        enabled = coalesce((p_data->>'enabled')::boolean, false), updated_at = now()
       where id = (p_data->>'id')::uuid returning id into v_id;
    end if;
  elsif p_kind = 'category_rule' then
    insert into public.intl_category_rules (category, subcategory, eligible, note)
    values (p_data->>'category', coalesce(p_data->>'subcategory', ''), (p_data->>'eligible')::boolean, nullif(btrim(coalesce(p_data->>'note', '')), ''))
    on conflict (category, subcategory) do update set eligible = excluded.eligible, note = excluded.note;
  elsif p_kind = 'product_rule' then
    v_ref := btrim(coalesce(p_data->>'reference', ''));
    v_product := coalesce(nullif(p_data->>'productId', '')::uuid, (select p.id from public.products p where p.reference = v_ref limit 1));
    if v_product is null then raise exception 'Produit introuvable (référence %).', v_ref using errcode = 'P0001'; end if;
    if p_data ? 'eligible' and p_data->>'eligible' is not null then
      insert into public.intl_product_rules (product_id, eligible, updated_by) values (v_product, (p_data->>'eligible')::boolean, v_uid)
      on conflict (product_id) do update set eligible = excluded.eligible, updated_at = now(), updated_by = v_uid;
    else
      delete from public.intl_product_rules where product_id = v_product;
    end if;
  else
    raise exception 'Réglage inconnu.' using errcode = 'P0001';
  end if;
  perform ezial_private.audit('admin', 'intl_' || p_kind || '_saved', 'international', v_id, p_data - 'phone');
  return jsonb_build_object('ok', true, 'id', v_id);
end; $$;

-- Liste des commandes internationales (actives par défaut).
create or replace function public.admin_intl_orders(p_include_done boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(x order by x->>'createdAt') from (
    select jsonb_build_object('orderId', o.id, 'orderNumber', o.order_number, 'createdAt', o.created_at, 'orderStatus', o.status,
      'paid', o.payment_status = 'paid', 'total', o.total_amount, 'feeXof', s.fee_xof, 'feeEur', s.fee_eur,
      'status', s.status, 'incident', s.incident, 'statusAt', s.status_at, 'weightGrams', s.weight_grams,
      'countryCode', s.country_code, 'cityId', s.city_id, 'city', ci.name, 'country', c.name,
      'pickupPoint', pp.name, 'pickupAddress', pp.address, 'pickupPostalCode', pp.postal_code,
      'recipientName', s.recipient_name, 'recipientPhone', s.recipient_phone,
      'buyerName', btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')), 'buyerPhone', o.phone,
      'batchId', s.batch_id, 'batchReference', b.reference, 'batchStatus', b.status,
      'shops', (select jsonb_agg(jsonb_build_object('name', sh.name, 'status', os.status) order by os.route_sequence)
                  from public.order_shops os join public.shops sh on sh.id = os.shop_id where os.order_id = o.id),
      'readyToShip', o.payment_status = 'paid' and o.status <> 'cancelled'
                     and not exists (select 1 from public.order_shops os where os.order_id = o.id and os.status not in ('ready', 'cancelled'))
                     and exists (select 1 from public.order_shops os where os.order_id = o.id and os.status = 'ready'),
      'itemsCount', (select coalesce(sum(oi.quantity), 0) from public.order_items oi where oi.order_id = o.id)) as x
    from public.international_shipments s join public.orders o on o.id = s.order_id
    join public.intl_cities ci on ci.id = s.city_id join public.intl_countries c on c.code = s.country_code
    left join public.intl_pickup_points pp on pp.id = s.pickup_point_id left join public.intl_batches b on b.id = s.batch_id
   where p_include_done or (s.status <> 'picked_up' and o.status <> 'cancelled' and o.created_at > now() - interval '120 days')
   order by o.created_at limit 500) q), '[]'::jsonb);
end; $$;

-- Changement de statut / incident pour un groupe de commandes : notifications clients automatiques.
create or replace function ezial_private.intl_set_status(p_order uuid, p_status text, p_incident text, p_clear_incident boolean, p_actor uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s public.international_shipments; o public.orders; v_city text; v_point text; v_title text; v_body text; v_changed boolean := false;
begin
  select * into s from public.international_shipments where order_id = p_order for update;
  select * into o from public.orders where id = p_order;
  if s.order_id is null or o.status = 'cancelled' then return false; end if;
  select ci.name into v_city from public.intl_cities ci where ci.id = s.city_id;
  select pp.name || coalesce(', ' || pp.address, '') into v_point from public.intl_pickup_points pp where pp.id = s.pickup_point_id;
  if p_status is not null and p_status is distinct from s.status then
    if o.payment_status <> 'paid' then raise exception 'Commande % non payée.', o.order_number using errcode = 'P0001'; end if;
    if p_status <> 'collecting' and exists (select 1 from public.order_shops os where os.order_id = p_order and os.status not in ('ready', 'cancelled')) then
      raise exception 'Commande % : toutes les boutiques ne sont pas prêtes.', o.order_number using errcode = 'P0001';
    end if;
    update public.international_shipments set status = p_status, status_at = now() where order_id = p_order;
    v_changed := true;
    v_title := case p_status when 'handed_over' then 'Votre commande est expédiée' when 'in_transit' then 'Votre commande est en route'
                             when 'available' then 'Votre commande est disponible' when 'picked_up' then 'Commande récupérée' end;
    v_body := case p_status
      when 'handed_over' then 'Votre commande ' || o.order_number || ' a quitté Dakar pour ' || v_city || '.'
      when 'in_transit' then 'Votre commande ' || o.order_number || ' est en route vers ' || v_city || '.'
      when 'available' then 'Votre commande ' || o.order_number || ' vous attend : ' || coalesce(v_point, v_city) || '. Munissez-vous de votre numéro de commande.'
      when 'picked_up' then 'Votre commande ' || o.order_number || ' a été récupérée. Merci pour votre confiance !' end;
    if p_status = 'picked_up' and o.status <> 'picked_up' then
      update public.orders set status = 'picked_up', updated_at = now() where id = p_order;
    end if;
  end if;
  if p_clear_incident and s.incident is not null then
    update public.international_shipments set incident = null where order_id = p_order; v_changed := true;
  elsif p_incident is not null and p_incident is distinct from s.incident then
    update public.international_shipments set incident = p_incident where order_id = p_order; v_changed := true;
    if v_title is null then
      v_title := case p_incident when 'delayed' then 'Votre commande est retardée' when 'unclaimed' then 'Votre commande vous attend toujours' else 'Information sur votre commande' end;
      v_body := case p_incident
        when 'delayed' then 'L''arrivée de votre commande ' || o.order_number || ' à ' || v_city || ' est retardée. Nous vous prévenons dès qu''elle est disponible.'
        when 'unclaimed' then 'Votre commande ' || o.order_number || ' n''a pas encore été récupérée : ' || coalesce(v_point, v_city) || '.'
        else 'Un incident concerne votre commande ' || o.order_number || '. Le service client Ezial vous contacte.' end;
    end if;
  end if;
  if v_changed then
    insert into public.intl_shipment_events (order_id, status, incident, actor)
    values (p_order, case when p_status is distinct from s.status then p_status end, case when p_clear_incident then 'resolved' else p_incident end, p_actor);
    if v_title is not null and o.customer_id is not null then
      perform public.notify_user(o.customer_id, 'international_shipment', v_title, v_body, '/compte/commande/' || coalesce(o.order_number, ''), o.id);
    end if;
  end if;
  return v_changed;
end; $$;

create or replace function public.admin_intl_update(p_order_ids uuid[], p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_n int := 0; v_uid uuid := (select auth.uid());
begin
  perform ezial_private.assert_admin();
  if p_patch ? 'status' and (p_patch->>'status') not in ('collecting', 'handed_over', 'in_transit', 'available', 'picked_up') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  if p_patch ? 'incident' and p_patch->>'incident' is not null and (p_patch->>'incident') not in ('delayed', 'lost', 'damaged', 'unclaimed') then raise exception 'Incident invalide.' using errcode = 'P0001'; end if;
  foreach v_id in array coalesce(p_order_ids, array[]::uuid[]) loop
    if p_patch ? 'weightGrams' then
      update public.international_shipments set weight_grams = nullif(p_patch->>'weightGrams', '')::int where order_id = v_id;
    end if;
    if p_patch ? 'removeFromBatch' then
      update public.international_shipments s set batch_id = null where s.order_id = v_id
         and exists (select 1 from public.intl_batches b where b.id = s.batch_id and b.status = 'open');
    end if;
    if ezial_private.intl_set_status(v_id, p_patch->>'status', case when p_patch ? 'incident' then p_patch->>'incident' end,
                                     p_patch ? 'incident' and p_patch->>'incident' is null, v_uid) then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('updated', v_n);
end; $$;

-- Lots : création à partir de commandes prêtes d'une même ville, mise à jour groupée.
create or replace function public.admin_intl_batch_create(p_order_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_city uuid; v_cities int; v_batch uuid; v_ref text; v_bad text;
begin
  perform ezial_private.assert_admin();
  if coalesce(array_length(p_order_ids, 1), 0) = 0 then raise exception 'Sélectionnez au moins une commande.' using errcode = 'P0001'; end if;
  select count(distinct s.city_id), min(s.city_id::text)::uuid into v_cities, v_city from public.international_shipments s where s.order_id = any (p_order_ids);
  if v_cities <> 1 then raise exception 'Un lot regroupe les commandes d''une seule ville.' using errcode = 'P0001'; end if;
  select string_agg(o.order_number, ', ') into v_bad from public.international_shipments s join public.orders o on o.id = s.order_id
   where s.order_id = any (p_order_ids) and (s.batch_id is not null or s.status <> 'collecting' or o.payment_status <> 'paid' or o.status = 'cancelled'
         or exists (select 1 from public.order_shops os where os.order_id = o.id and os.status not in ('ready', 'cancelled')));
  if v_bad is not null then raise exception 'Commandes non prêtes ou déjà dans un lot : %.', v_bad using errcode = 'P0001'; end if;
  v_ref := 'LOT-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  insert into public.intl_batches (reference, city_id, created_by) values (v_ref, v_city, (select auth.uid())) returning id into v_batch;
  update public.international_shipments set batch_id = v_batch where order_id = any (p_order_ids);
  return jsonb_build_object('id', v_batch, 'reference', v_ref);
end; $$;

create or replace function public.admin_intl_batch_update(p_batch_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.intl_batches; v_status text := p_patch->>'status'; v_ids uuid[]; v_uid uuid := (select auth.uid());
begin
  perform ezial_private.assert_admin();
  select * into b from public.intl_batches where id = p_batch_id for update;
  if b.id is null then raise exception 'Lot introuvable.' using errcode = 'P0001'; end if;
  if v_status is not null and v_status not in ('open', 'handed_over', 'in_transit', 'available', 'closed') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  update public.intl_batches set
    status = coalesce(v_status, status),
    departure_date = case when p_patch ? 'departureDate' then nullif(p_patch->>'departureDate', '')::date else departure_date end,
    carrier_reference = case when p_patch ? 'carrierReference' then nullif(btrim(coalesce(p_patch->>'carrierReference', '')), '') else carrier_reference end,
    transport_cost_xof = case when p_patch ? 'transportCostXof' then nullif(p_patch->>'transportCostXof', '')::int else transport_cost_xof end,
    handling_cost_xof = case when p_patch ? 'handlingCostXof' then nullif(p_patch->>'handlingCostXof', '')::int else handling_cost_xof end,
    updated_at = now()
   where id = b.id;
  -- Statut du lot reporté sur toutes ses commandes (les commandes déjà récupérées ne reculent pas).
  if v_status in ('handed_over', 'in_transit', 'available') then
    select array_agg(order_id) into v_ids from public.international_shipments where batch_id = b.id and status <> 'picked_up';
    perform public.admin_intl_update(coalesce(v_ids, array[]::uuid[]), jsonb_build_object('status', v_status));
  end if;
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.admin_intl_batches() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(x order by x->>'createdAt' desc) from (
    select jsonb_build_object('id', b.id, 'reference', b.reference, 'status', b.status, 'cityId', b.city_id, 'city', ci.name, 'country', c.name,
      'departureDate', b.departure_date, 'carrierReference', b.carrier_reference, 'transportCostXof', b.transport_cost_xof,
      'handlingCostXof', b.handling_cost_xof, 'createdAt', b.created_at, 'partnerName', c.partner_name,
      'orders', count(s.order_id), 'weightGrams', sum(s.weight_grams), 'missingWeights', count(s.order_id) filter (where s.weight_grams is null),
      'revenueXof', coalesce(sum(s.fee_xof), 0),
      'marginXof', coalesce(sum(s.fee_xof), 0) - coalesce(b.transport_cost_xof, 0) - coalesce(b.handling_cost_xof, 0)) as x
    from public.intl_batches b join public.intl_cities ci on ci.id = b.city_id join public.intl_countries c on c.code = ci.country_code
    left join public.international_shipments s on s.batch_id = b.id
   group by b.id, ci.name, c.name, c.partner_name order by b.created_at desc limit 200) q), '[]'::jsonb);
end; $$;

-- Rentabilité : forfaits encaissés (commandes payées) − coûts réels saisis sur les lots.
create or replace function public.admin_intl_finance(p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := coalesce(p_from, now() - interval '30 days'); v_to timestamptz := coalesce(p_to, now());
begin
  perform ezial_private.assert_admin();
  return (select jsonb_build_object(
    'orders', count(*), 'customerPaidXof', coalesce(sum(o.total_amount), 0), 'shippingRevenueXof', coalesce(sum(s.fee_xof), 0),
    'productsXof', coalesce(sum(o.total_amount - s.fee_xof), 0),
    'commissionsXof', coalesce((select sum(os.commission_amount) from public.order_shops os where os.order_id in (
        select s2.order_id from public.international_shipments s2 join public.orders o2 on o2.id = s2.order_id
         where o2.payment_status = 'paid' and o2.created_at between v_from and v_to) and os.status <> 'cancelled'), 0),
    'transportCostXof', coalesce((select sum(b.transport_cost_xof) from public.intl_batches b where b.created_at between v_from and v_to), 0),
    'handlingCostXof', coalesce((select sum(b.handling_cost_xof) from public.intl_batches b where b.created_at between v_from and v_to), 0),
    'weightGrams', coalesce(sum(s.weight_grams), 0), 'weighedOrders', count(s.weight_grams))
    from public.international_shipments s join public.orders o on o.id = s.order_id
   where o.payment_status = 'paid' and o.created_at between v_from and v_to);
end; $$;

-- 9. Droits ------------------------------------------------------------------------------------------------------------
revoke all on function ezial_private.intl_product_eligible(uuid) from public, anon, authenticated;
revoke all on function ezial_private.intl_open(uuid) from public, anon, authenticated;
revoke all on function ezial_private.intl_destinations(boolean) from public, anon, authenticated;
revoke all on function ezial_private.intl_set_status(uuid, text, text, boolean, uuid) from public, anon, authenticated;
revoke all on function public.international_offer() from public, anon;
grant execute on function public.international_offer() to authenticated;
revoke all on function public.international_public_info() from public;
grant execute on function public.international_public_info() to anon, authenticated;
revoke all on function public.international_cart_check(uuid[]) from public;
grant execute on function public.international_cart_check(uuid[]) to anon, authenticated;
revoke all on function public.create_international_order(jsonb) from public, anon;
grant execute on function public.create_international_order(jsonb) to authenticated;
revoke all on function public.my_international_shipment(uuid) from public, anon;
grant execute on function public.my_international_shipment(uuid) to authenticated;
do $$
declare f text;
begin
  foreach f in array array['public.admin_intl_overview()', 'public.admin_intl_save(text,jsonb)', 'public.admin_intl_orders(boolean)',
                           'public.admin_intl_update(uuid[],jsonb)', 'public.admin_intl_batch_create(uuid[])', 'public.admin_intl_batch_update(uuid,jsonb)',
                           'public.admin_intl_batches()', 'public.admin_intl_finance(timestamptz,timestamptz)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'international désactivé' as controle, not enabled as ok from public.international_settings
union all select 'France et 8 villes inactives', (select count(*) from public.intl_cities where country_code = 'FR' and not enabled) = 8 and not (select enabled from public.intl_countries where code = 'FR')
union all select 'create_order : drapeau international', position('international-1-retrait-gp' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) > 0
union all select 'aucune mission pour l''international', to_regprocedure('ezial_private.ensure_delivery_mission(uuid)') is null or position('international-1-retrait-gp' in pg_get_functiondef(to_regprocedure('ezial_private.ensure_delivery_mission(uuid)'))) > 0
union all select 'offre invisible des visiteurs', (public.international_public_info()->>'enabled')::boolean = false
union all select 'anon sans création', not has_function_privilege('anon', 'public.create_international_order(jsonb)', 'execute');

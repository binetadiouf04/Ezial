-- Pick up (demande de la personne, 1er janv. 2027) : l'admin demande à un livreur d'aller récupérer des articles (colis offerts)
-- et de les déposer au siège. Aucun lien avec une commande, aucun code, aucun nom de cliente, aucun argent : le livreur est payé
-- par une prime, donnée à la main après le dépôt (admin_give_driver_bonus, une seule par pick up : request_id = id du pick up).
-- Idempotent. Retour arrière : docs/sql/pick-up-retour.sql
create table if not exists public.driver_pickups (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,                       -- un double appui ne crée jamais deux pick up
  only_driver_id uuid references public.profiles(id),     -- null = tous les livreurs, le premier qui accepte
  driver_id uuid references public.profiles(id),
  status text not null default 'available' check (status in ('available', 'accepted', 'deposited', 'cancelled')),
  kind text not null default 'pickup' check (kind in ('pickup', 'return')),   -- 'return' : article repris chez une cliente (docs/sql/retour-livreur.sql)
  claim_id uuid references public.order_claims(id),
  refund_id uuid references public.customer_refunds(id),
  note text check (char_length(note) <= 300),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  deposited_at timestamptz,
  cancelled_at timestamptz
);
create table if not exists public.driver_pickup_stops (
  id uuid primary key default gen_random_uuid(),
  pickup_id uuid not null references public.driver_pickups(id) on delete cascade,
  seq integer not null,
  shop_id uuid references public.shops(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  phone text,
  address text,
  latitude numeric,
  longitude numeric,
  items text not null check (char_length(items) between 1 and 600),
  done_at timestamptz,
  unique (pickup_id, seq)
);
create index if not exists driver_pickups_open on public.driver_pickups (status, created_at desc);
create unique index if not exists driver_pickups_claim on public.driver_pickups (claim_id) where claim_id is not null and status <> 'cancelled';
create index if not exists driver_pickups_refund on public.driver_pickups (refund_id) where refund_id is not null;
create index if not exists driver_pickup_stops_shop on public.driver_pickup_stops (shop_id);
create index if not exists driver_pickup_stops_supplier on public.driver_pickup_stops (supplier_id);
alter table public.driver_pickups enable row level security;        -- aucune règle : lecture et écriture par les fonctions seulement
alter table public.driver_pickup_stops enable row level security;
revoke all on public.driver_pickups, public.driver_pickup_stops from public, anon, authenticated;

create or replace function ezial_private.pickup_stops(p_pickup uuid, p_phone boolean) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'phone', case when p_phone then s.phone end, 'address', s.address,
           'latitude', s.latitude, 'longitude', s.longitude, 'items', s.items, 'done', s.done_at is not null) order by s.seq), '[]'::jsonb)
    from public.driver_pickup_stops s where s.pickup_id = p_pickup;
$$;
revoke all on function ezial_private.pickup_stops(uuid, boolean) from public, anon, authenticated;

-- Lieux proposés à l'admin, avec ce qui reste à prendre pour les colis offerts (commandes COLLAB01 pas encore récupérées).
create or replace function public.admin_pickup_places() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((
    with lieu as (
      select 'shop' as kind, s.id, s.name, coalesce(s.neighborhood, s.address_text) as zone from public.shops s where s.status::text = 'active' and not coalesce(s.is_official, false)
      union all select 'supplier', f.id, f.name, coalesce(f.neighborhood, f.address_text) from public.suppliers f where f.is_active),
    article as (
      select case when ps.supplier_id is not null then 'supplier' else 'shop' end as kind, coalesce(ps.supplier_id, i.shop_id) as id, o.created_at,
             i.quantity || ' × ' || i.product_name || coalesce((select ' (' || string_agg(x.value, ', ' order by x.key) || ')' from jsonb_each_text(coalesce(i.selected_options, '{}'::jsonb)) x
               where x.value not in ('', 'Taille standard')), '') as texte
        from public.orders o join public.order_items i on i.order_id = o.id
        left join public.product_suppliers ps on ps.product_id = i.product_id and ps.supplier_id is not null
       where o.promo_code = 'COLLAB01' and o.status::text in ('confirmed', 'preparing'))
    select jsonb_agg(jsonb_build_object('kind', l.kind, 'id', l.id, 'name', l.name, 'zone', l.zone,
             'todo', (select string_agg(a.texte, E'\n' order by a.created_at) from article a where a.kind = l.kind and a.id = l.id
                        and not exists (select 1 from public.driver_pickup_stops st join public.driver_pickups p on p.id = st.pickup_id
                                         where p.status <> 'cancelled' and p.created_at > a.created_at and coalesce(st.supplier_id, st.shop_id) = l.id))) order by l.name)
      from lieu l), '[]'::jsonb);
end $$;

create or replace function public.admin_create_pickup(p_request_id uuid, p_driver_id uuid, p_note text, p_stops jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v_id uuid; e jsonb; n int := 0; v_items text; v_shop public.shops; v_sup public.suppliers; d record;
begin
  perform ezial_private.assert_admin();
  if p_request_id is null then raise exception 'Demande invalide.' using errcode = 'P0001'; end if;
  select id into v_id from public.driver_pickups where request_id = p_request_id;
  if v_id is not null then return v_id; end if;
  if jsonb_typeof(p_stops) is distinct from 'array' or jsonb_array_length(p_stops) not between 1 and 10 then raise exception 'Ajoutez entre 1 et 10 arrêts.' using errcode = 'P0001'; end if;
  if p_driver_id is not null and not exists (select 1 from public.profiles p where p.id = p_driver_id and p.role::text = 'driver' and not coalesce(p.is_suspended, false)) then
    raise exception 'Livreur introuvable.' using errcode = 'P0001';
  end if;
  insert into public.driver_pickups (request_id, only_driver_id, note, created_by)
  values (p_request_id, p_driver_id, nullif(btrim(left(coalesce(p_note, ''), 300)), ''), (select auth.uid()))
  on conflict (request_id) do nothing returning id into v_id;
  if v_id is null then return (select id from public.driver_pickups where request_id = p_request_id); end if;
  for e in select value from jsonb_array_elements(p_stops) loop
    n := n + 1;
    v_items := btrim(left(coalesce(e->>'items', ''), 600));
    if v_items = '' then raise exception 'Écrivez quoi récupérer à l’arrêt %.', n using errcode = 'P0001'; end if;
    if e->>'kind' = 'shop' then
      select * into v_shop from public.shops where id = (e->>'id')::uuid and status::text = 'active';
      if v_shop.id is null then raise exception 'Boutique introuvable.' using errcode = 'P0001'; end if;
      insert into public.driver_pickup_stops (pickup_id, seq, shop_id, name, phone, address, latitude, longitude, items)
      values (v_id, n, v_shop.id, left(v_shop.name, 80), v_shop.phone, coalesce(nullif(v_shop.address_text, ''), v_shop.neighborhood), v_shop.latitude, v_shop.longitude, v_items);
    elsif e->>'kind' = 'supplier' then
      select * into v_sup from public.suppliers where id = (e->>'id')::uuid and is_active;
      if v_sup.id is null then raise exception 'Fournisseur introuvable.' using errcode = 'P0001'; end if;
      insert into public.driver_pickup_stops (pickup_id, seq, supplier_id, name, phone, address, latitude, longitude, items)
      values (v_id, n, v_sup.id, left(v_sup.name, 80), v_sup.phone, coalesce(nullif(v_sup.address_text, ''), v_sup.neighborhood), v_sup.latitude, v_sup.longitude, v_items);
    else
      if btrim(coalesce(e->>'name', '')) = '' or btrim(coalesce(e->>'address', '')) = '' then raise exception 'Écrivez le nom et l’adresse de l’arrêt %.', n using errcode = 'P0001'; end if;
      insert into public.driver_pickup_stops (pickup_id, seq, name, phone, address, items)
      values (v_id, n, btrim(left(e->>'name', 80)), nullif(btrim(left(coalesce(e->>'phone', ''), 30)), ''), btrim(left(e->>'address', 200)), v_items);
    end if;
  end loop;
  for d in select p.id from public.profiles p where p.role::text = 'driver' and not coalesce(p.is_suspended, false) and (p_driver_id is null or p.id = p_driver_id) loop
    perform public.notify_user(d.id, 'driver_pickup', 'Nouveau pick up', n || case when n > 1 then ' arrêts' else ' arrêt' end || ', à déposer au siège Ezial.', '/pro/driver', null, null, null, null);
  end loop;
  return v_id;
end $$;

create or replace function public.admin_pickups() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'status', p.status, 'note', p.note, 'driverId', coalesce(p.driver_id, p.only_driver_id),
           'driverName', (select btrim(coalesce(d.first_name, '') || ' ' || coalesce(d.last_name, '')) from public.profiles d where d.id = coalesce(p.driver_id, p.only_driver_id)),
           'createdAt', p.created_at, 'depositedAt', p.deposited_at, 'stops', ezial_private.pickup_stops(p.id, true),
           'bonus', (select b.amount from public.driver_bonuses b where b.request_id = p.id and b.cancelled_at is null)) order by p.created_at desc)
    from (select * from public.driver_pickups order by created_at desc limit 50) p), '[]'::jsonb);
end $$;

-- L'admin annule un pick up, ou le termine elle-même si le livreur a oublié de confirmer.
create or replace function public.admin_close_pickup(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path to '' as $$
declare p public.driver_pickups;
begin
  perform ezial_private.assert_admin();
  select * into p from public.driver_pickups where id = p_id for update;
  if p.id is null then raise exception 'Pick up introuvable.' using errcode = 'P0001'; end if;
  if p.status in ('deposited', 'cancelled') then return; end if;
  if p_action = 'cancel' then
    update public.driver_pickups set status = 'cancelled', cancelled_at = now() where id = p.id;
    if p.driver_id is not null then perform public.notify_user(p.driver_id, 'driver_pickup', 'Pick up annulé', 'Le pick up a été annulé par Ezial.', '/pro/driver', null, null, null, null); end if;
  elsif p_action = 'deposit' and p.status = 'accepted' then
    update public.driver_pickup_stops set done_at = now() where pickup_id = p.id and done_at is null;
    update public.driver_pickups set status = 'deposited', deposited_at = now() where id = p.id;
  else raise exception 'Action impossible.' using errcode = 'P0001'; end if;
end $$;

-- Côté livreur : ce qui lui est proposé et ce qu'il a accepté. Le téléphone des lieux n'apparaît qu'après l'acceptation.
create or replace function public.driver_pickups() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v uuid := ezial_private.assert_driver();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'status', p.status, 'note', p.note, 'createdAt', p.created_at,
           'stops', ezial_private.pickup_stops(p.id, p.status = 'accepted')) order by p.status = 'available', p.created_at)
    from public.driver_pickups p
   where (p.status = 'accepted' and p.driver_id = v) or (p.status = 'available' and (p.only_driver_id is null or p.only_driver_id = v))), '[]'::jsonb);
end $$;

create or replace function public.driver_accept_pickup(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare v uuid := ezial_private.assert_driver(); v_ok uuid;
begin
  update public.driver_pickups set driver_id = v, status = 'accepted', accepted_at = now()
   where id = p_id and status = 'available' and (only_driver_id is null or only_driver_id = v) returning id into v_ok;
  if v_ok is null then
    if exists (select 1 from public.driver_pickups where id = p_id and status = 'accepted' and driver_id = v) then return; end if;
    raise exception 'Ce pick up n’est plus disponible.' using errcode = 'P0001';
  end if;
  perform public.notify_admins('driver_pickup', (select coalesce(first_name, 'Un livreur') from public.profiles where id = v) || ' a accepté le pick up', '/pro/admin/livraisons/pickup', null, null, null, null);
end $$;

create or replace function public.driver_pickup_stop_done(p_stop_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare v uuid := ezial_private.assert_driver(); v_ok uuid;
begin
  update public.driver_pickup_stops s set done_at = coalesce(s.done_at, now())
    from public.driver_pickups p where s.id = p_stop_id and p.id = s.pickup_id and p.driver_id = v and p.status = 'accepted' returning s.id into v_ok;
  if v_ok is null then raise exception 'Ce pick up n’est plus en cours.' using errcode = 'P0001'; end if;
end $$;

create or replace function public.driver_deposit_pickup(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare v uuid := ezial_private.assert_driver(); p public.driver_pickups;
begin
  select * into p from public.driver_pickups where id = p_id and driver_id = v for update;
  if p.id is null or p.status not in ('accepted', 'deposited') then raise exception 'Ce pick up n’est plus en cours.' using errcode = 'P0001'; end if;
  if p.status = 'deposited' then return; end if;
  if exists (select 1 from public.driver_pickup_stops where pickup_id = p.id and done_at is null) then raise exception 'Récupérez d’abord tous les articles.' using errcode = 'P0001'; end if;
  update public.driver_pickups set status = 'deposited', deposited_at = now() where id = p.id;
  perform public.notify_admins('driver_pickup', (select coalesce(first_name, 'Le livreur') from public.profiles where id = v) || ' a déposé le pick up au siège', '/pro/admin/livraisons/pickup', null, null, null, null);
end $$;

do $$ declare f text; begin
  foreach f in array array['admin_pickup_places()', 'admin_create_pickup(uuid, uuid, text, jsonb)', 'admin_pickups()', 'admin_close_pickup(uuid, text)',
    'driver_pickups()', 'driver_accept_pickup(uuid)', 'driver_pickup_stop_done(uuid)', 'driver_deposit_pickup(uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

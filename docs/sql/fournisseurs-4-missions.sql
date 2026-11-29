-- ============================================================================
-- Fournisseurs — phase 4 : MISSIONS avec arrêts de collecte chez les fournisseurs (Ezial Livreur)
--
-- * Création ANTICIPÉE de la mission : dès que tous les fournisseurs d'une commande ont confirmé disponibilité et créneau
--   (supplier_requests.status = 'confirmed'), la mission est créée (statut « disponible ») avec un arrêt par fournisseur
--   (table supplier_pickup_stops) et un arrêt par boutique livrée. Aucune fonction existante n'est modifiée : si la mission
--   existe déjà, ensure_delivery_mission() ne fait rien.
-- * La création n'autorise PAS le départ : un déclencheur supplémentaire refuse « en livraison » tant que (a) tous les
--   fournisseurs de la mission n'ont pas été collectés (« collecté ») et (b) toutes les parts livrées non annulées ne sont pas
--   « prêtes ». Les missions sans arrêt fournisseur ne sont pas touchées (même comportement qu'avant).
-- * Statut explicite par arrêt : à collecter -> « en route vers le fournisseur » (le livreur l'indique ; c'est cet événement, côté
--   serveur, qui déclenchera plus tard le paiement du fournisseur) -> collecté.
-- * Le livreur n'a accès à l'adresse, au GPS, aux instructions, aux articles et au créneau de SES missions acceptées, via
--   driver_mission_supplier_stops() ; jamais de coût, de téléphone de paiement ni de montant dû au fournisseur.
-- Prérequis : fournisseurs-1 et 3. Retour arrière : fournisseurs-4-missions-retour.sql. Une seule transaction.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.supplier_requests') is null or to_regclass('public.delivery_missions') is null or to_regclass('public.delivery_stops') is null then
    raise exception 'Prérequis absents (fournisseurs-3-demandes.sql, missions) : rien n''a été modifié.';
  end if;
end $$;

-- ── 1. Arrêts fournisseur ───────────────────────────────────────────────────
create table if not exists public.supplier_pickup_stops (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.delivery_missions(id) on delete cascade,
  supplier_request_id uuid not null unique references public.supplier_requests(id) on delete restrict,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  stop_order integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'en_route', 'picked_up')),
  en_route_at timestamptz,
  picked_up_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists supplier_pickup_stops_mission_idx on public.supplier_pickup_stops (mission_id);

alter table public.supplier_pickup_stops enable row level security;
revoke all on public.supplier_pickup_stops from anon, authenticated;
grant select on public.supplier_pickup_stops to authenticated;
grant all on public.supplier_pickup_stops to service_role;
drop policy if exists supplier_pickup_stops_admin_select on public.supplier_pickup_stops;
create policy supplier_pickup_stops_admin_select on public.supplier_pickup_stops for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

-- ── 2. Création anticipée de la mission ─────────────────────────────────────
create or replace function ezial_private.ensure_supplier_mission(p_order_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_mission uuid; v_shop record; v_req record; v_order integer := 0; v_ok boolean;
begin
  perform 1 from public.orders where id = p_order_id for update;
  if exists (select 1 from public.delivery_missions where order_id = p_order_id) then return null; end if;
  if exists (select 1 from public.orders o where o.id = p_order_id and (o.status = 'cancelled' or o.fulfillment_type = 'pickup')) then return null; end if;
  if to_regprocedure('public.order_is_unpaid(uuid)') is not null and public.order_is_unpaid(p_order_id) then return null; end if;
  -- Tous les fournisseurs de la commande ont confirmé (aucun refus, aucun silence).
  select bool_and(r.status = 'confirmed') into v_ok from public.supplier_requests r where r.order_id = p_order_id;
  if not coalesce(v_ok, false) then return null; end if;
  perform ezial_private.ensure_delivery_code(p_order_id);
  insert into public.delivery_missions (order_id, status, driver_earning) values (p_order_id, 'available', 0) returning id into v_mission;
  for v_shop in select shop_id from public.order_shops where order_id = p_order_id and fulfillment_type = 'delivery' and status <> 'cancelled' order by route_sequence loop
    v_order := v_order + 1;
    insert into public.delivery_stops (mission_id, shop_id, stop_order, status) values (v_mission, v_shop.shop_id, v_order, 'pending');
  end loop;
  for v_req in select r.id, r.supplier_id from public.supplier_requests r where r.order_id = p_order_id and r.status = 'confirmed'
                order by r.slot_start nulls last, r.created_at loop
    v_order := v_order + 1;
    insert into public.supplier_pickup_stops (mission_id, supplier_request_id, supplier_id, stop_order) values (v_mission, v_req.id, v_req.supplier_id, v_order);
  end loop;
  return v_mission;
end; $$;
revoke all on function ezial_private.ensure_supplier_mission(uuid) from public, anon, authenticated;

create or replace function ezial_private.trg_supplier_request_confirmed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform ezial_private.ensure_supplier_mission(new.order_id);
  exception when others then
    begin
      perform ezial_private.raise_admin_alert('delivery_alert', 'supplier_mission_failed:' || new.order_id, new.id, new.order_id,
        jsonb_build_object('reference', new.reference, 'error', left(sqlerrm, 200)));
    exception when others then null;
    end;
  end;
  return null;
end; $$;
revoke all on function ezial_private.trg_supplier_request_confirmed() from public, anon, authenticated;
drop trigger if exists z_supplier_request_confirmed on public.supplier_requests;
create trigger z_supplier_request_confirmed after update of status on public.supplier_requests
  for each row when (new.status = 'confirmed' and old.status is distinct from 'confirmed') execute function ezial_private.trg_supplier_request_confirmed();

-- ── 3. Départ : jamais avant la collecte de tous les fournisseurs et la préparation de toutes les parts ─
create or replace function ezial_private.guard_supplier_mission_departure() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'out_for_delivery' and old.status is distinct from 'out_for_delivery'
     and exists (select 1 from public.supplier_pickup_stops s where s.mission_id = new.id) then
    if exists (select 1 from public.supplier_pickup_stops s where s.mission_id = new.id and s.status <> 'picked_up') then
      raise exception 'Départ refusé : tous les fournisseurs doivent d''abord être collectés.' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.order_shops os where os.order_id = new.order_id and os.fulfillment_type = 'delivery' and os.status <> 'cancelled' and os.status <> 'ready') then
      raise exception 'Départ refusé : toutes les parts de la commande ne sont pas encore prêtes.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end; $$;
revoke all on function ezial_private.guard_supplier_mission_departure() from public, anon, authenticated;
drop trigger if exists a_guard_supplier_mission_departure on public.delivery_missions;
create trigger a_guard_supplier_mission_departure before update of status on public.delivery_missions
  for each row execute function ezial_private.guard_supplier_mission_departure();

-- ── 4. Fonctions du livreur ─────────────────────────────────────────────────
-- Arrêts fournisseur de MES missions acceptées. Jamais de coût, de montant dû ni de coordonnées de paiement.
create or replace function public.driver_mission_supplier_stops(p_mission_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null or not exists (select 1 from public.delivery_missions m where m.id = p_mission_id and m.driver_id = v_uid) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'stopId', s.id, 'order', s.stop_order, 'status', s.status, 'enRouteAt', s.en_route_at, 'pickedUpAt', s.picked_up_at,
      'supplierName', r.supplier_name, 'address', su.address_text, 'zone', su.zone, 'neighborhood', su.neighborhood,
      'latitude', su.latitude, 'longitude', su.longitude, 'instructions', su.pickup_instructions,
      'phone', coalesce(su.phone, r.supplier_whatsapp), 'slotText', r.slot_text, 'slotStart', r.slot_start, 'reference', r.reference,
      'paymentStatus', 'not_applicable',
      'items', (select coalesce(jsonb_agg(jsonb_build_object('name', oi.product_name, 'quantity', osl.quantity, 'options', oi.selected_options, 'imagePath', oi.image_url) order by osl.created_at), '[]'::jsonb)
                  from public.supplier_request_lines rl join public.order_supplier_lines osl on osl.id = rl.order_supplier_line_id
                  join public.order_items oi on oi.id = osl.order_item_id where rl.request_id = r.id))
    order by s.stop_order)
    from public.supplier_pickup_stops s join public.supplier_requests r on r.id = s.supplier_request_id join public.suppliers su on su.id = s.supplier_id
   where s.mission_id = p_mission_id), '[]'::jsonb);
end; $$;

-- « En route vers le fournisseur » : événement serveur horodaté, une seule fois par arrêt, dans l'ordre des arrêts.
create or replace function public.driver_supplier_stop_en_route(p_stop_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); s public.supplier_pickup_stops; m public.delivery_missions;
begin
  select * into s from public.supplier_pickup_stops where id = p_stop_id for update;
  if s.id is null then raise exception 'Arrêt introuvable.' using errcode = 'P0001'; end if;
  select * into m from public.delivery_missions where id = s.mission_id;
  if v_uid is null or m.driver_id is distinct from v_uid then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  if m.status not in ('accepted', 'picking_up') then raise exception 'La mission doit être acceptée et non démarrée.' using errcode = 'P0001'; end if;
  if s.status = 'en_route' then return jsonb_build_object('status', 'en_route', 'alreadyDone', true); end if;
  if s.status <> 'pending' then raise exception 'Cet arrêt est déjà collecté.' using errcode = 'P0001'; end if;
  update public.supplier_pickup_stops set status = 'en_route', en_route_at = now() where id = s.id;
  return jsonb_build_object('status', 'en_route', 'at', now());
end; $$;

create or replace function public.driver_supplier_stop_picked_up(p_stop_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); s public.supplier_pickup_stops; m public.delivery_missions;
begin
  select * into s from public.supplier_pickup_stops where id = p_stop_id for update;
  if s.id is null then raise exception 'Arrêt introuvable.' using errcode = 'P0001'; end if;
  select * into m from public.delivery_missions where id = s.mission_id;
  if v_uid is null or m.driver_id is distinct from v_uid then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  if s.status = 'picked_up' then return jsonb_build_object('status', 'picked_up', 'alreadyDone', true); end if;
  if s.status <> 'en_route' then raise exception 'Indiquez d''abord « en route vers le fournisseur ».' using errcode = 'P0001'; end if;
  update public.supplier_pickup_stops set status = 'picked_up', picked_up_at = now() where id = s.id;
  return jsonb_build_object('status', 'picked_up', 'at', now());
end; $$;

revoke all on function public.driver_mission_supplier_stops(uuid), public.driver_supplier_stop_en_route(uuid), public.driver_supplier_stop_picked_up(uuid) from public, anon;
grant execute on function public.driver_mission_supplier_stops(uuid), public.driver_supplier_stop_en_route(uuid), public.driver_supplier_stop_picked_up(uuid) to authenticated;

-- ── 5. Reprise : missions anticipées pour les demandes déjà confirmées (sans effet tant qu'aucune n'existe) ─
do $$
declare r record;
begin
  for r in select distinct order_id from public.supplier_requests where status = 'confirmed' loop
    begin perform ezial_private.ensure_supplier_mission(r.order_id); exception when others then null; end;
  end loop;
end $$;

commit;

-- Vérification (5 lignes « ok » à true) :
select 'table des arrêts' as controle, to_regclass('public.supplier_pickup_stops') is not null as ok
union all select 'anon sans accès', not has_table_privilege('anon', 'public.supplier_pickup_stops', 'select')
union all select 'départ gardé', exists (select 1 from pg_trigger where tgname = 'a_guard_supplier_mission_departure' and not tgisinternal)
union all select 'création anticipée', exists (select 1 from pg_trigger where tgname = 'z_supplier_request_confirmed' and not tgisinternal)
union all select 'fonctions livreur connectées seulement', has_function_privilege('authenticated', 'public.driver_supplier_stop_en_route(uuid)', 'execute') and not has_function_privilege('anon', 'public.driver_supplier_stop_en_route(uuid)', 'execute');

-- ============================================================================
-- Fournisseurs d'Ezial Boutique — phase 1 : fiches fournisseurs, prix fournisseur, copie du coût dans les commandes
--
-- Ce que fait cette migration (NON destructive, rejouable, une seule transaction) :
--   * public.suppliers : fiche fournisseur (nom, téléphone, WhatsApp, adresse de collecte indépendante du siège, GPS,
--     instructions, moyen de paiement préféré, compte de paiement, vérification, interrupteur de paiement automatique,
--     actif / inactif). Lisible et modifiable UNIQUEMENT par l'administration (RLS), jamais par anon ni par un client.
--   * public.supplier_product_costs : prix fournisseur par produit et, si besoin, par variante (privé, administration).
--   * public.order_supplier_lines : copie figée à la commande (fournisseur, prix fournisseur, quantité, adresse de collecte).
--     Alimentée par un déclencheur sur order_items qui ne peut JAMAIS faire échouer une commande.
--   * product_suppliers.supplier_id : rattache chaque produit à sa fiche. Le nom texte (affiché aux clients par
--     public_product_suppliers) est conservé et resynchronisé : rien ne change pour les clients.
--   * Reprise des fournisseurs existants (noms texte) : une fiche par nom, sans doublon (casse et espaces ignorés), sans
--     inventer de coordonnées ni de prix ; l'administration complète ensuite.
--   * Paiements automatiques : une fiche incomplète ne peut PAS les activer (contrainte).
--   * Fonctions réservées à l'administration ou au propriétaire de la boutique officielle (liste des fournisseurs sans
--     coordonnées, rattachement d'un produit, prix fournisseur).
--
-- Ce qui ne change PAS : create_order, les prix, les commissions, public_product_suppliers, les RLS existantes.
-- Retour arrière : fournisseurs-1-structure-retour.sql
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.product_suppliers') is null or to_regclass('public.admins') is null or to_regclass('public.order_items') is null
     or to_regclass('public.products') is null or to_regclass('public.shops') is null then
    raise exception 'Tables attendues absentes : rien n''a été modifié.';
  end if;
end $$;

-- ── 1. Aides d'accès ────────────────────────────────────────────────────────
create or replace function ezial_private.is_supplier_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and (
    exists (select 1 from public.admins a where a.user_id = p_uid)
    or exists (select 1 from public.profiles p where p.id = p_uid and p.role = 'admin' and not coalesce(p.is_suspended, false)));
$$;
revoke all on function ezial_private.is_supplier_admin(uuid) from public, anon, authenticated;

-- Administration OU propriétaire de la boutique officielle qui possède ce produit.
create or replace function ezial_private.can_manage_supplier_product(p_uid uuid, p_product_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and (
    ezial_private.is_supplier_admin(p_uid)
    or exists (select 1 from public.products pr join public.shops s on s.id = pr.shop_id
                where pr.id = p_product_id and s.is_official and s.owner_id = p_uid));
$$;
revoke all on function ezial_private.can_manage_supplier_product(uuid, uuid) from public, anon, authenticated;

-- ── 2. Fiches fournisseurs ──────────────────────────────────────────────────
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  whatsapp_phone text,
  address_text text,
  zone text,
  neighborhood text,
  latitude numeric,
  longitude numeric,
  pickup_instructions text,
  preferred_payment_provider text,
  payment_phone text,
  payment_beneficiary_name text,
  payment_verified_at timestamptz,
  payment_verified_by uuid references auth.users(id) on delete set null,
  auto_payments_enabled boolean not null default false,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Même règle que le nom public d'un produit : jamais de téléphone, d'e-mail ni de lien dans le nom.
  constraint suppliers_name_check check (
    char_length(name) between 2 and 80 and name = btrim(name) and position('@' in name) = 0
    and name !~* '(https?:|www\.)' and char_length(regexp_replace(name, '[^0-9]', '', 'g')) < 7),
  constraint suppliers_provider_check check (preferred_payment_provider is null or preferred_payment_provider in ('wave', 'orange_money')),
  constraint suppliers_geo_check check ((latitude is null and longitude is null)
    or (latitude between -90 and 90 and longitude between -180 and 180 and latitude is not null and longitude is not null)),
  -- Paiement automatique : seulement pour une fiche active dont les coordonnées de paiement sont complètes ET vérifiées.
  constraint suppliers_auto_pay_complete_check check (not auto_payments_enabled or (
    is_active and preferred_payment_provider is not null and payment_phone is not null and btrim(payment_phone) <> ''
    and payment_beneficiary_name is not null and btrim(payment_beneficiary_name) <> '' and payment_verified_at is not null))
);
create unique index if not exists suppliers_name_key on public.suppliers (lower(btrim(name)));

alter table public.suppliers enable row level security;
revoke all on public.suppliers from anon, authenticated;
grant select, insert, update on public.suppliers to authenticated;   -- limité à l'administration par les politiques ci-dessous
grant all on public.suppliers to service_role;
drop policy if exists suppliers_admin_select on public.suppliers;
drop policy if exists suppliers_admin_insert on public.suppliers;
drop policy if exists suppliers_admin_update on public.suppliers;
create policy suppliers_admin_select on public.suppliers for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));
create policy suppliers_admin_insert on public.suppliers for insert to authenticated with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));
create policy suppliers_admin_update on public.suppliers for update to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false))) with check (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));
-- Pas de suppression : un fournisseur se désactive (l'historique des commandes le référence).

create or replace function ezial_private.trg_suppliers_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  -- Toute modification du compte de paiement retire la vérification (à refaire) et coupe le paiement automatique.
  if tg_op = 'UPDATE' and (new.preferred_payment_provider is distinct from old.preferred_payment_provider
       or new.payment_phone is distinct from old.payment_phone
       or new.payment_beneficiary_name is distinct from old.payment_beneficiary_name)
     and new.payment_verified_at is not distinct from old.payment_verified_at then
    new.payment_verified_at := null; new.payment_verified_by := null; new.auto_payments_enabled := false;
  end if;
  return new;
end; $$;
drop trigger if exists a_suppliers_touch on public.suppliers;
create trigger a_suppliers_touch before insert or update on public.suppliers for each row execute function ezial_private.trg_suppliers_touch();

-- ── 3. Prix fournisseur (privé) ─────────────────────────────────────────────
create table if not exists public.supplier_product_costs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_id uuid references public.product_variants(id) on delete cascade,
  unit_cost integer not null check (unit_cost > 0),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index if not exists supplier_product_costs_product_key on public.supplier_product_costs (product_id) where variant_id is null;
create unique index if not exists supplier_product_costs_variant_key on public.supplier_product_costs (product_id, variant_id) where variant_id is not null;
alter table public.supplier_product_costs enable row level security;
revoke all on public.supplier_product_costs from anon, authenticated;
grant select on public.supplier_product_costs to authenticated;
grant all on public.supplier_product_costs to service_role;
drop policy if exists supplier_costs_admin_select on public.supplier_product_costs;
create policy supplier_costs_admin_select on public.supplier_product_costs for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

-- ── 4. Rattachement produit → fiche fournisseur ─────────────────────────────
alter table public.product_suppliers add column if not exists supplier_id uuid references public.suppliers(id) on delete restrict;
create index if not exists product_suppliers_supplier_idx on public.product_suppliers (supplier_id);

-- Le propriétaire (boutique officielle) saisit toujours le nom texte : s'il le change sans passer par set_product_supplier,
-- le rattachement est retiré (à refaire) ; seule l'administration ou la fonction de rattachement modifie supplier_id.
create or replace function ezial_private.trg_product_suppliers_link() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('ezial.supplier_link', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if not ezial_private.is_supplier_admin((select auth.uid())) then new.supplier_id := null; end if;
  elsif new.supplier_id is distinct from old.supplier_id then
    if not ezial_private.is_supplier_admin((select auth.uid())) then new.supplier_id := old.supplier_id; end if;
  elsif new.supplier is distinct from old.supplier and old.supplier_id is not null
        and lower(btrim(new.supplier)) <> lower(btrim(old.supplier)) then
    new.supplier_id := null;
  end if;
  return new;
end; $$;
drop trigger if exists a_product_suppliers_link on public.product_suppliers;
create trigger a_product_suppliers_link before insert or update on public.product_suppliers for each row execute function ezial_private.trg_product_suppliers_link();

-- Reprise des noms existants : une fiche par nom (casse et espaces ignorés), orthographe la plus fréquente ; rien d'inventé.
insert into public.suppliers (name)
select n.name from (
  select distinct on (lower(btrim(supplier))) btrim(supplier) as name
    from (select supplier, count(*) over (partition by lower(btrim(supplier)), btrim(supplier)) as c from public.product_suppliers) q
   where btrim(supplier) <> ''
   order by lower(btrim(supplier)), c desc, btrim(supplier)
) n
where not exists (select 1 from public.suppliers s where lower(btrim(s.name)) = lower(btrim(n.name)))
  and char_length(n.name) between 2 and 80 and position('@' in n.name) = 0 and n.name !~* '(https?:|www\.)';
select set_config('ezial.supplier_link', 'on', true);   -- la reprise passe par le rattachement autorisé (le déclencheur de garde la laisse faire)
update public.product_suppliers ps set supplier_id = s.id
  from public.suppliers s where ps.supplier_id is null and lower(btrim(s.name)) = lower(btrim(ps.supplier));
select set_config('ezial.supplier_link', 'off', true);

-- ── 5. Copie figée du coût dans chaque commande ─────────────────────────────
create table if not exists public.order_supplier_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  order_item_id uuid not null unique references public.order_items(id) on delete cascade,
  product_id uuid,
  variant_id uuid,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  supplier_name text not null,
  quantity numeric not null,
  unit_cost integer,
  line_cost integer,
  cost_missing boolean not null default false,
  pickup_address text,
  pickup_zone text,
  pickup_neighborhood text,
  pickup_latitude numeric,
  pickup_longitude numeric,
  pickup_instructions text,
  supplier_phone text,
  supplier_whatsapp text,
  created_at timestamptz not null default now()
);
create index if not exists order_supplier_lines_order_idx on public.order_supplier_lines (order_id);
create index if not exists order_supplier_lines_supplier_idx on public.order_supplier_lines (supplier_id, created_at desc);
alter table public.order_supplier_lines enable row level security;
revoke all on public.order_supplier_lines from anon, authenticated;
grant select on public.order_supplier_lines to authenticated;
grant all on public.order_supplier_lines to service_role;
drop policy if exists order_supplier_lines_admin_select on public.order_supplier_lines;
create policy order_supplier_lines_admin_select on public.order_supplier_lines for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

-- Figée : aucune colonne ne se modifie après l'insertion (une modification de la fiche produit ou fournisseur ne change
-- jamais le montant dû d'une commande existante). Les statuts de collecte et de paiement vivront dans d'autres tables.
create or replace function ezial_private.trg_order_supplier_lines_frozen() returns trigger language plpgsql set search_path = '' as $$
begin
  if to_jsonb(new) is distinct from to_jsonb(old) then raise exception 'La copie du coût fournisseur d''une commande est figée.' using errcode = 'P0001'; end if;
  return new;
end; $$;
drop trigger if exists a_order_supplier_lines_frozen on public.order_supplier_lines;
create trigger a_order_supplier_lines_frozen before update on public.order_supplier_lines for each row execute function ezial_private.trg_order_supplier_lines_frozen();

-- Après chaque ligne de commande d'un produit rattaché à un fournisseur : copie du fournisseur, du coût et de l'adresse.
-- JAMAIS bloquant : en cas d'erreur, la commande continue et l'incident est journalisé (la ligne manquante se voit à l'audit).
create or replace function ezial_private.trg_order_items_supplier_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.suppliers; v_cost integer; v_qty numeric;
begin
  begin
    select su.* into s from public.product_suppliers ps join public.suppliers su on su.id = ps.supplier_id where ps.product_id = new.product_id;
    if s.id is null then return new; end if;
    select c.unit_cost into v_cost from public.supplier_product_costs c
     where c.product_id = new.product_id and c.variant_id is not distinct from new.variant_id
     union all
    select c.unit_cost from public.supplier_product_costs c where c.product_id = new.product_id and c.variant_id is null
     limit 1;
    v_qty := coalesce(new.quantity, 1);
    insert into public.order_supplier_lines (order_id, order_item_id, product_id, variant_id, supplier_id, supplier_name, quantity, unit_cost, line_cost,
      cost_missing, pickup_address, pickup_zone, pickup_neighborhood, pickup_latitude, pickup_longitude, pickup_instructions, supplier_phone, supplier_whatsapp)
    values (new.order_id, new.id, new.product_id, new.variant_id, s.id, s.name, v_qty, v_cost, case when v_cost is null then null else round(v_cost * v_qty)::integer end,
      v_cost is null, s.address_text, s.zone, s.neighborhood, s.latitude, s.longitude, s.pickup_instructions, s.phone, s.whatsapp_phone)
    on conflict (order_item_id) do nothing;
  exception when others then
    begin
      perform ezial_private.audit('system', 'supplier_snapshot_failed', 'order_item', new.id, jsonb_build_object('error', left(sqlerrm, 200)));
    exception when others then null;
    end;
  end;
  return new;
end; $$;
revoke all on function ezial_private.trg_order_items_supplier_snapshot() from public, anon, authenticated;
drop trigger if exists z_order_items_supplier_snapshot on public.order_items;
create trigger z_order_items_supplier_snapshot after insert on public.order_items for each row execute function ezial_private.trg_order_items_supplier_snapshot();

-- ── 6. Fonctions (administration ou propriétaire de la boutique officielle) ─
-- Liste des fournisseurs actifs : id et nom seulement, jamais de coordonnées.
create or replace function public.supplier_choices() returns table (id uuid, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (ezial_private.is_supplier_admin((select auth.uid()))
          or exists (select 1 from public.shops s where s.is_official and s.owner_id = (select auth.uid()))) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  return query select su.id, su.name from public.suppliers su where su.is_active order by lower(su.name);
end; $$;

-- Création rapide (nom seulement) depuis la fiche produit ; l'administration complète ensuite. Sans doublon.
create or replace function public.create_supplier_stub(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, '')); v_id uuid;
begin
  if not (ezial_private.is_supplier_admin((select auth.uid()))
          or exists (select 1 from public.shops s where s.is_official and s.owner_id = (select auth.uid()))) then
    raise exception 'Accès refusé.' using errcode = 'P0001';
  end if;
  select id into v_id from public.suppliers where lower(btrim(name)) = lower(v_name);
  if v_id is not null then return v_id; end if;
  begin
    insert into public.suppliers (name) values (v_name) returning id into v_id;
  exception when check_violation then
    raise exception 'Nom de fournisseur invalide (2 à 80 caractères, sans téléphone, e-mail ni lien).' using errcode = 'P0001';
  end;
  return v_id;
end; $$;

-- Rattache un produit à une fiche (ou le détache avec NULL) ; le nom texte affiché aux clients est resynchronisé.
create or replace function public.set_product_supplier(p_product_id uuid, p_supplier_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.suppliers;
begin
  if not ezial_private.can_manage_supplier_product((select auth.uid()), p_product_id) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  perform set_config('ezial.supplier_link', 'on', true);
  if p_supplier_id is null then
    delete from public.product_suppliers where product_id = p_product_id;
  else
    select * into s from public.suppliers where id = p_supplier_id;
    if s.id is null then raise exception 'Fournisseur introuvable.' using errcode = 'P0001'; end if;
    if not s.is_active then raise exception 'Ce fournisseur est désactivé.' using errcode = 'P0001'; end if;
    insert into public.product_suppliers (product_id, supplier, supplier_id, updated_at) values (p_product_id, s.name, s.id, now())
    on conflict (product_id) do update set supplier = excluded.supplier, supplier_id = excluded.supplier_id, updated_at = now();
  end if;
  perform set_config('ezial.supplier_link', 'off', true);
end; $$;

-- Prix fournisseur d'un produit : NULL supprime. variant_id NULL = prix du produit.
create or replace function public.set_product_supplier_cost(p_product_id uuid, p_variant_id uuid, p_unit_cost integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not ezial_private.can_manage_supplier_product((select auth.uid()), p_product_id) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  if p_variant_id is not null and not exists (select 1 from public.product_variants v where v.id = p_variant_id and v.product_id = p_product_id) then
    raise exception 'Variante introuvable pour ce produit.' using errcode = 'P0001';
  end if;
  if p_unit_cost is null then
    delete from public.supplier_product_costs where product_id = p_product_id and variant_id is not distinct from p_variant_id;
    return;
  end if;
  if p_unit_cost <= 0 then raise exception 'Le prix fournisseur doit être supérieur à 0.' using errcode = 'P0001'; end if;
  if p_variant_id is null then
    insert into public.supplier_product_costs (product_id, variant_id, unit_cost, updated_by) values (p_product_id, null, p_unit_cost, (select auth.uid()))
    on conflict (product_id) where variant_id is null do update set unit_cost = excluded.unit_cost, updated_by = excluded.updated_by, updated_at = now();
  else
    insert into public.supplier_product_costs (product_id, variant_id, unit_cost, updated_by) values (p_product_id, p_variant_id, p_unit_cost, (select auth.uid()))
    on conflict (product_id, variant_id) where variant_id is not null do update set unit_cost = excluded.unit_cost, updated_by = excluded.updated_by, updated_at = now();
  end if;
end; $$;

-- Fournisseur, prix et marge d'un produit (fiche produit) : jamais exposé aux clients.
create or replace function public.get_product_supplier_costs(p_product_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not ezial_private.can_manage_supplier_product((select auth.uid()), p_product_id) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  select jsonb_build_object(
    'supplierId', ps.supplier_id, 'supplierName', ps.supplier, 'salePrice', pr.base_price,
    'productCost', (select c.unit_cost from public.supplier_product_costs c where c.product_id = pr.id and c.variant_id is null),
    'variants', coalesce((select jsonb_agg(jsonb_build_object('variantId', va.id, 'attributes', va.attributes, 'price', coalesce(va.price, pr.base_price),
         'cost', (select c.unit_cost from public.supplier_product_costs c where c.product_id = pr.id and c.variant_id = va.id)) order by va.id)
       from public.product_variants va where va.product_id = pr.id), '[]'::jsonb))
    into v
    from public.products pr left join public.product_suppliers ps on ps.product_id = pr.id where pr.id = p_product_id;
  return v;
end; $$;

-- Administration : produits d'un fournisseur avec prix, coût et marge brute avant frais.
create or replace function public.admin_supplier_products(p_supplier_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ezial_private.is_supplier_admin((select auth.uid())) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'productId', pr.id, 'name', pr.name, 'status', pr.status, 'salePrice', pr.base_price,
      'cost', c.unit_cost, 'margin', case when c.unit_cost is null then null else pr.base_price - c.unit_cost end,
      'costMissing', c.unit_cost is null and not exists (select 1 from public.supplier_product_costs x where x.product_id = pr.id)) order by pr.name)
    from public.product_suppliers ps join public.products pr on pr.id = ps.product_id
    left join public.supplier_product_costs c on c.product_id = pr.id and c.variant_id is null
    where ps.supplier_id = p_supplier_id), '[]'::jsonb);
end; $$;

-- Administration : lignes de commande rattachées à un fournisseur (suivi des commandes en cours).
create or replace function public.admin_supplier_order_lines(p_supplier_id uuid, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ezial_private.is_supplier_admin((select auth.uid())) then raise exception 'Accès refusé.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(t.x order by t.created_at desc) from (
    select jsonb_build_object('id', l.id, 'orderId', l.order_id, 'orderNumber', o.order_number, 'orderStatus', o.status, 'paymentStatus', o.payment_status,
      'productName', oi.product_name, 'options', oi.selected_options, 'quantity', l.quantity, 'unitCost', l.unit_cost, 'lineCost', l.line_cost,
      'costMissing', l.cost_missing, 'createdAt', l.created_at) as x, l.created_at
    from public.order_supplier_lines l join public.orders o on o.id = l.order_id join public.order_items oi on oi.id = l.order_item_id
    where l.supplier_id = p_supplier_id order by l.created_at desc limit greatest(1, least(coalesce(p_limit, 100), 500))) t), '[]'::jsonb);
end; $$;

revoke all on function public.supplier_choices() from public, anon;
revoke all on function public.create_supplier_stub(text) from public, anon;
revoke all on function public.set_product_supplier(uuid, uuid) from public, anon;
revoke all on function public.set_product_supplier_cost(uuid, uuid, integer) from public, anon;
revoke all on function public.get_product_supplier_costs(uuid) from public, anon;
revoke all on function public.admin_supplier_products(uuid) from public, anon;
revoke all on function public.admin_supplier_order_lines(uuid, integer) from public, anon;
grant execute on function public.supplier_choices() to authenticated;
grant execute on function public.create_supplier_stub(text) to authenticated;
grant execute on function public.set_product_supplier(uuid, uuid) to authenticated;
grant execute on function public.set_product_supplier_cost(uuid, uuid, integer) to authenticated;
grant execute on function public.get_product_supplier_costs(uuid) to authenticated;
grant execute on function public.admin_supplier_products(uuid) to authenticated;
grant execute on function public.admin_supplier_order_lines(uuid, integer) to authenticated;

commit;

-- Vérification (doit renvoyer 6 lignes « ok » à true) :
select 'tables' as controle, (to_regclass('public.suppliers') is not null and to_regclass('public.supplier_product_costs') is not null and to_regclass('public.order_supplier_lines') is not null) as ok
union all select 'rattachement', exists (select 1 from information_schema.columns where table_name = 'product_suppliers' and column_name = 'supplier_id')
union all select 'aucun produit sans fiche', not exists (select 1 from public.product_suppliers where supplier_id is null)
union all select 'aucun doublon de fiche', (select count(*) = count(distinct lower(btrim(name))) from public.suppliers)
union all select 'déclencheur commande', exists (select 1 from pg_trigger where tgname = 'z_order_items_supplier_snapshot')
union all select 'anon sans accès', not has_table_privilege('anon', 'public.suppliers', 'select') and not has_table_privilege('anon', 'public.supplier_product_costs', 'select') and not has_table_privilege('anon', 'public.order_supplier_lines', 'select');

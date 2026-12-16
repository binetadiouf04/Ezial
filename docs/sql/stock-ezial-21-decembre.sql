-- Stock propre d'Ezial disponible à une date (15 déc. 2026, demande de la personne).
--
-- Règle fondée sur l'origine réelle du stock, jamais sur le nom de la boutique :
--  * un produit qui a un fournisseur (public.product_suppliers) est vendu sur le stock du
--    fournisseur : il est toujours commandable selon son stock réel ;
--  * un produit de la boutique officielle (shops.is_official) sans fournisseur est du stock
--    propre d'Ezial : l'équipe peut lui fixer une date de disponibilité explicite
--    (products.available_from). Avant cette date, il ne peut pas être commandé.
-- La date n'est réglable que par un administrateur (admin_set_product_available_from,
-- verrou sur la colonne). Aucune donnée n'est renseignée ici : voir
-- stock-ezial-21-decembre-donnees.sql (liste à confirmer).
--
-- Alertes « Me prévenir quand il est disponible » : product_availability_alerts, une par
-- client et par produit, sans commande ni paiement. notify_availability_alerts() envoie
-- une seule notification (Ezial + push, via notify_user) par client et par produit, quand
-- la date est atteinte ET le produit réellement disponible (actif, boutique active,
-- stock > 0), avec un lien vers la fiche produit. Appelée toutes les 10 minutes par
-- pg_cron, à chaque réapprovisionnement et à chaque changement de statut ou de date.
-- Heure de Dakar = UTC (Africa/Dakar, UTC+0) : 21 déc. 2026 00:00 Dakar = 2026-12-21 00:00 UTC.
-- Idempotent. Retour : stock-ezial-21-decembre-retour.sql.

create schema if not exists ezial_private;

-- 1. Date de disponibilité ------------------------------------------------------
alter table public.products add column if not exists available_from timestamptz;
comment on column public.products.available_from is
  'Stock propre d''Ezial : date (heure de Dakar = UTC) à partir de laquelle le produit peut être commandé. Null = disponible. Ignorée si le produit a un fournisseur. Réglée par un administrateur uniquement.';

-- Date effective : nulle si le produit a un fournisseur (stock du fournisseur, disponible).
create or replace function ezial_private.product_pending_until(p_product_id uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.product_suppliers ps where ps.product_id = p.id) then null
              else p.available_from end
    from public.products p where p.id = p_product_id;
$$;
revoke all on function ezial_private.product_pending_until(uuid) from public, anon, authenticated;

create or replace function ezial_private.fr_day_month(p_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select extract(day from (p_at at time zone 'Africa/Dakar'))::int::text || ' '
      || (array['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'])
         [extract(month from (p_at at time zone 'Africa/Dakar'))::int];
$$;
revoke all on function ezial_private.fr_day_month(timestamptz) from public, anon, authenticated;

-- Verrou : seuls un administrateur ou le système (aucun utilisateur connecté) changent la date.
create or replace function ezial_private.products_available_from_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'INSERT' and new.available_from is not null)
     or (tg_op = 'UPDATE' and new.available_from is distinct from old.available_from) then
    if auth.uid() is not null and not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
      raise exception 'Seule l''équipe Ezial peut fixer la date de disponibilité d''un produit.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function ezial_private.products_available_from_guard() from public, anon, authenticated;
drop trigger if exists trg_products_available_from_guard on public.products;
create trigger trg_products_available_from_guard
  before insert or update of available_from on public.products
  for each row execute function ezial_private.products_available_from_guard();

-- Commande : refus d'un produit pas encore disponible (create_order, commandes internationales,
-- toute insertion de ligne). La commande entière est annulée, stock compris.
create or replace function ezial_private.order_items_available_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_until timestamptz; v_name text;
begin
  v_until := ezial_private.product_pending_until(new.product_id);
  if v_until is not null and v_until > now() then
    select p.name into v_name from public.products p where p.id = new.product_id;
    raise exception '« % » sera disponible le % : il ne peut pas encore être commandé.', coalesce(v_name, 'Ce produit'), ezial_private.fr_day_month(v_until)
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function ezial_private.order_items_available_guard() from public, anon, authenticated;
drop trigger if exists a_order_items_available_guard on public.order_items;
create trigger a_order_items_available_guard
  before insert on public.order_items
  for each row execute function ezial_private.order_items_available_guard();

-- Lecture publique : produits en vente pas encore disponibles (id et date seulement).
create or replace function public.public_pending_products()
returns table(product_id uuid, available_from timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.available_from
    from public.products p
   where p.status = 'active' and p.available_from > now()
     and not exists (select 1 from public.product_suppliers ps where ps.product_id = p.id);
$$;
revoke all on function public.public_pending_products() from public;
grant execute on function public.public_pending_products() to anon, authenticated;

-- 2. Alertes ----------------------------------------------------------------------
create table if not exists public.product_availability_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  constraint product_availability_alerts_once unique (user_id, product_id)
);
create index if not exists product_availability_alerts_pending_idx
  on public.product_availability_alerts (product_id) where notified_at is null;

alter table public.product_availability_alerts enable row level security;
revoke all on public.product_availability_alerts from anon, authenticated;
grant select, insert, delete on public.product_availability_alerts to authenticated;
drop policy if exists product_availability_alerts_select_own on public.product_availability_alerts;
create policy product_availability_alerts_select_own on public.product_availability_alerts
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists product_availability_alerts_insert_own on public.product_availability_alerts;
create policy product_availability_alerts_insert_own on public.product_availability_alerts
  for insert to authenticated with check (user_id = (select auth.uid()) and notified_at is null);
drop policy if exists product_availability_alerts_delete_own on public.product_availability_alerts;
create policy product_availability_alerts_delete_own on public.product_availability_alerts
  for delete to authenticated using (user_id = (select auth.uid()));
drop policy if exists product_availability_alerts_admin_select on public.product_availability_alerts;
create policy product_availability_alerts_admin_select on public.product_availability_alerts
  for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

-- Inscription : 'subscribed' (nouvelle), 'already' (déjà inscrit), 'available' (déjà commandable, rien enregistré).
create or replace function public.subscribe_availability_alert(p_product_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := auth.uid(); v_until timestamptz;
begin
  if v_uid is null then
    raise exception 'Connectez-vous pour être prévenu de la disponibilité.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.products p where p.id = p_product_id and p.status = 'active') then
    raise exception 'Produit introuvable.' using errcode = 'P0001';
  end if;
  v_until := ezial_private.product_pending_until(p_product_id);
  if v_until is null or v_until <= now() then return 'available'; end if;
  insert into public.product_availability_alerts (user_id, product_id) values (v_uid, p_product_id)
  on conflict on constraint product_availability_alerts_once do nothing;
  if found then return 'subscribed'; end if;
  return 'already';
end;
$$;
revoke all on function public.subscribe_availability_alert(uuid) from public, anon;
grant execute on function public.subscribe_availability_alert(uuid) to authenticated;

-- 3. Notification unique ----------------------------------------------------------
create or replace function public.notify_availability_alerts(p_product_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare r record; n integer := 0;
begin
  for r in
    select a.id, a.user_id, p.id as pid, p.name, coalesce(nullif(to_jsonb(p) ->> 'slug', ''), p.id::text) as url_key
      from public.product_availability_alerts a
      join public.products p on p.id = a.product_id
      join public.shops s on s.id = p.shop_id
     where a.notified_at is null
       and (p_product_id is null or a.product_id = p_product_id)
       and p.status = 'active' and p.archived_at is null and s.status = 'active'
       and coalesce(ezial_private.product_pending_until(p.id), '-infinity'::timestamptz) <= now()
       and exists (select 1 from public.product_variants v where v.product_id = p.id and v.stock > 0)
     for update of a skip locked
  loop
    begin
      update public.product_availability_alerts set notified_at = now() where id = r.id;
      perform public.notify_user(r.user_id, 'product_available', 'Votre produit est disponible',
        '« ' || r.name || ' » est disponible sur Ezial. Commandez-le dès maintenant.',
        '/produit/' || r.url_key);
      n := n + 1;
    exception when others then
      -- Notification impossible : l'alerte reste en attente pour le prochain passage.
      raise warning 'Alerte de disponibilité % non envoyée : %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;
revoke all on function public.notify_availability_alerts(uuid) from public, anon, authenticated;

-- Déclenchement immédiat : réapprovisionnement, remise en vente ou date modifiée.
create or replace function ezial_private.trg_availability_alerts_product()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_pid uuid;
begin
  if tg_table_name = 'product_variants' then v_pid := new.product_id; else v_pid := new.id; end if;
  if exists (select 1 from public.product_availability_alerts a where a.product_id = v_pid and a.notified_at is null) then
    perform public.notify_availability_alerts(v_pid);
  end if;
  return null;
end;
$$;
revoke all on function ezial_private.trg_availability_alerts_product() from public, anon, authenticated;
drop trigger if exists z_availability_alerts_restock on public.product_variants;
create trigger z_availability_alerts_restock
  after update of stock on public.product_variants
  for each row when (new.stock > 0 and coalesce(old.stock, 0) <= 0)
  execute function ezial_private.trg_availability_alerts_product();
drop trigger if exists z_availability_alerts_product on public.products;
create trigger z_availability_alerts_product
  after update of status, available_from on public.products
  for each row when (new.status = 'active' and (old.status is distinct from new.status or old.available_from is distinct from new.available_from))
  execute function ezial_private.trg_availability_alerts_product();

-- 4. Réglage administrateur -------------------------------------------------------
create or replace function public.admin_set_product_available_from(p_product_id uuid, p_available_from timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.products p join public.shops s on s.id = p.shop_id where p.id = p_product_id and s.is_official) then
    raise exception 'Seuls les produits du stock propre d''Ezial Boutique peuvent avoir une date de disponibilité.' using errcode = 'P0001';
  end if;
  if p_available_from is not null and exists (select 1 from public.product_suppliers ps where ps.product_id = p_product_id) then
    raise exception 'Ce produit est fourni par un fournisseur : son stock est disponible, aucune date à fixer.' using errcode = 'P0001';
  end if;
  update public.products set available_from = p_available_from where id = p_product_id;
  return p_available_from;
end;
$$;
revoke all on function public.admin_set_product_available_from(uuid, timestamptz) from public, anon;
grant execute on function public.admin_set_product_available_from(uuid, timestamptz) to authenticated;

-- 5. Planification (pg_cron, déjà utilisé en production) : toutes les 10 minutes.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'availability-alerts') then
      perform cron.unschedule('availability-alerts');
    end if;
    perform cron.schedule('availability-alerts', '*/10 * * * *', 'select public.notify_availability_alerts();');
  end if;
end $$;

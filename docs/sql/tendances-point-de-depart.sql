-- Tendances : nouveau point de départ et interactions réelles des clients (15 déc. 2026, demande de la personne).
--
-- Avant : product_popularity() comptait tous les favoris (depuis toujours) et les achats
-- des 90 derniers jours, y compris ceux des comptes internes (testeurs de paiement,
-- administrateurs, vendeur qui achète ou met en favori son propre produit). Les vues de
-- fiche et les ajouts au panier n'étaient enregistrés que sur l'appareil (jamais comptés).
--
-- Après :
--  * public.trending_settings.trending_since : point de départ du classement. Seules les
--    interactions postérieures comptent. L'historique (favoris, commandes, interactions)
--    n'est jamais supprimé ; on peut repartir de zéro avec admin_reset_trending().
--  * public.product_interactions : vues de fiche et ajouts au panier des clients connectés,
--    une ligne au plus par client, produit, type et jour (heure de Dakar), écrites
--    uniquement par record_product_interaction(). Ignorées : visiteur non connecté,
--    administrateur, testeur de paiement, propriétaire de la boutique (aperçu vendeur),
--    produit ou boutique inactifs, plus de 200 interactions par jour et par compte.
--  * product_popularity() : favoris ×2, achats ×3 (90 jours max), ajouts au panier ×1,
--    vues ×0,5, tous postérieurs au point de départ, comptes internes exclus,
--    commandes annulées exclues. Renvoie toujours un ordre, jamais un chiffre.
-- Idempotent : rejouer ne change pas le point de départ déjà fixé.
-- Retour : tendances-point-de-depart-retour.sql.

create schema if not exists ezial_private;

-- 1. Point de départ ------------------------------------------------------------
create table if not exists public.trending_settings (
  id boolean primary key default true check (id),
  trending_since timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Première exécution : point de départ = maintenant. Pour une date précise, exécuter ensuite :
--   update public.trending_settings set trending_since = '2026-12-15 00:00:00+00', updated_at = now() where id;
insert into public.trending_settings (id) values (true) on conflict (id) do nothing;

alter table public.trending_settings enable row level security;
revoke all on public.trending_settings from anon, authenticated;
grant select on public.trending_settings to authenticated;
drop policy if exists trending_settings_admin_select on public.trending_settings;
create policy trending_settings_admin_select on public.trending_settings
  for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

-- 2. Interactions des clients ---------------------------------------------------
create table if not exists public.product_interactions (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('view', 'cart')),
  day date not null default ((now() at time zone 'Africa/Dakar')::date),
  created_at timestamptz not null default now(),
  constraint product_interactions_once_a_day unique (user_id, product_id, kind, day)
);
create index if not exists product_interactions_created_idx on public.product_interactions (created_at);
create index if not exists product_interactions_product_idx on public.product_interactions (product_id);

alter table public.product_interactions enable row level security;
revoke all on public.product_interactions from anon, authenticated;
grant select on public.product_interactions to authenticated;
drop policy if exists product_interactions_admin_select on public.product_interactions;
create policy product_interactions_admin_select on public.product_interactions
  for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

-- Comptes internes : jamais comptés dans les tendances.
create or replace function ezial_private.is_internal_account(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    exists (select 1 from public.admins a where a.user_id = p_user)
    or exists (select 1 from public.payment_testers t where t.user_id = p_user));
$$;
revoke all on function ezial_private.is_internal_account(uuid) from public, anon, authenticated;

create or replace function public.record_product_interaction(p_product_id uuid, p_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day date := (now() at time zone 'Africa/Dakar')::date;
begin
  if v_uid is null or p_product_id is null or p_kind is null or p_kind not in ('view', 'cart') then return false; end if;
  if ezial_private.is_internal_account(v_uid) then return false; end if;
  -- Produit en vente d'une boutique active, et jamais le propriétaire (aperçu vendeur).
  if not exists (
    select 1 from public.products p join public.shops s on s.id = p.shop_id
     where p.id = p_product_id and p.status = 'active' and p.archived_at is null
       and s.status = 'active' and s.owner_id is distinct from v_uid
  ) then return false; end if;
  -- Anti-abus : 200 interactions par jour et par compte au plus.
  if (select count(*) from public.product_interactions i where i.user_id = v_uid and i.day = v_day) >= 200 then return false; end if;
  insert into public.product_interactions (product_id, user_id, kind, day)
  values (p_product_id, v_uid, p_kind, v_day)
  on conflict on constraint product_interactions_once_a_day do nothing;
  return found;
end;
$$;
revoke all on function public.record_product_interaction(uuid, text) from public, anon;
grant execute on function public.record_product_interaction(uuid, text) to authenticated;

-- 3. Classement -------------------------------------------------------------------
create or replace function public.product_popularity()
returns table(product_id uuid, popularity_rank integer)
language sql
stable
security definer
set search_path = ''
as $$
  with cfg as (
    select coalesce((select t.trending_since from public.trending_settings t where t.id), '-infinity'::timestamptz) as since
  ),
  fav as (
    select f.product_id, count(*)::numeric as n
      from public.favorites f
      join public.products p on p.id = f.product_id
      join public.shops s on s.id = p.shop_id
      cross join cfg
     where f.created_at >= cfg.since
       and f.user_id is distinct from s.owner_id
       and not ezial_private.is_internal_account(f.user_id)
     group by f.product_id
  ),
  sold as (
    select oi.product_id, sum(oi.quantity)::numeric as n
      from public.order_items oi
      join public.order_shops os on os.id = oi.order_shop_id
      join public.orders o on o.id = oi.order_id
      join public.products p on p.id = oi.product_id
      join public.shops s on s.id = p.shop_id
      cross join cfg
     where oi.created_at >= greatest(cfg.since, now() - interval '90 days')
       and coalesce(os.status, '') <> 'cancelled'
       and coalesce(o.status, '') <> 'cancelled'
       and o.customer_id is distinct from s.owner_id
       and not ezial_private.is_internal_account(o.customer_id)
     group by oi.product_id
  ),
  seen as (
    select i.product_id, sum(case when i.kind = 'cart' then 1 else 0.5 end)::numeric as n
      from public.product_interactions i
      join public.products p on p.id = i.product_id
      join public.shops s on s.id = p.shop_id
      cross join cfg
     where i.created_at >= cfg.since
       and i.user_id is distinct from s.owner_id
       and not ezial_private.is_internal_account(i.user_id)
     group by i.product_id
  ),
  scored as (
    select p.id as product_id,
           coalesce(fav.n, 0) * 2 + coalesce(sold.n, 0) * 3 + coalesce(seen.n, 0) as score,
           p.created_at
      from public.products p
      left join fav on fav.product_id = p.id
      left join sold on sold.product_id = p.id
      left join seen on seen.product_id = p.id
     where p.status = 'active'
       and (fav.n is not null or sold.n is not null or seen.n is not null)
  )
  select s.product_id, (row_number() over (order by s.score desc, s.created_at desc))::integer as popularity_rank
    from scored s
   order by popularity_rank
   limit 300;
$$;
revoke all on function public.product_popularity() from public;
grant execute on function public.product_popularity() to anon, authenticated;

-- 4. Nouveau départ à la demande (administrateurs) : l'historique est conservé.
create or replace function public.admin_reset_trending()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare v_since timestamptz := now();
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;
  update public.trending_settings set trending_since = v_since, updated_at = now() where id;
  return v_since;
end;
$$;
revoke all on function public.admin_reset_trending() from public, anon;
grant execute on function public.admin_reset_trending() to authenticated;

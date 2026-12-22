-- 22 déc. 2026 — Collections d'événements (Korité, Tabaski, fêtes…) pilotées depuis l'Admin (demande de la personne).
-- L'administratrice crée une collection, choisit ses produits, l'active ou la désactive : active, elle s'affiche en haut de
-- l'accueil et sur sa page /collection/<adresse>. Aucune table n'est lisible directement (RLS sans règle) : tout passe par
-- des fonctions ; l'écriture est réservée aux administrateurs (public.admins). Seuls les produits « actifs » sont montrés.
begin;
create table if not exists public.home_collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 60),
  title text not null check (length(btrim(title)) between 2 and 80),
  subtitle text check (subtitle is null or length(subtitle) <= 160),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
create table if not exists public.home_collection_products (
  collection_id uuid not null references public.home_collections(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  position integer not null default 0,
  primary key (collection_id, product_id));
create index if not exists home_collection_products_product_idx on public.home_collection_products (product_id);
alter table public.home_collections enable row level security;
alter table public.home_collection_products enable row level security;
revoke all on public.home_collections, public.home_collection_products from public, anon, authenticated;

-- Public : collections actives et leurs produits actifs, dans l'ordre choisi.
create or replace function public.public_active_collections() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'title', c.title, 'subtitle', c.subtitle,
    'productIds', coalesce((select jsonb_agg(cp.product_id order by cp.position) from public.home_collection_products cp
                             join public.products p on p.id = cp.product_id and p.status = 'active' where cp.collection_id = c.id), '[]'::jsonb))
    order by c.created_at desc), '[]'::jsonb)
  from public.home_collections c where c.active;
$$;

create or replace function public.admin_collections() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.promotions_assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'title', c.title, 'subtitle', c.subtitle, 'active', c.active,
    'productIds', coalesce((select jsonb_agg(cp.product_id order by cp.position) from public.home_collection_products cp where cp.collection_id = c.id), '[]'::jsonb))
    order by c.created_at desc) from public.home_collections c), '[]'::jsonb);
end $$;

create or replace function public.admin_save_collection(p_id uuid, p_title text, p_subtitle text, p_slug text, p_product_ids uuid[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; v_slug text; v_try integer := 1; v_title text := btrim(coalesce(p_title, '')); v_ids uuid[];
begin
  perform ezial_private.promotions_assert_admin();
  if length(v_title) < 2 or length(v_title) > 80 then raise exception 'Le titre doit faire entre 2 et 80 caractères.' using errcode = 'P0001'; end if;
  if p_subtitle is not null and length(p_subtitle) > 160 then raise exception 'Le sous-titre est limité à 160 caractères.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(x.pid order by x.ord), '{}') into v_ids from (select distinct on (u.pid) u.pid, u.ord
    from unnest(coalesce(p_product_ids, '{}')) with ordinality as u(pid, ord) order by u.pid, u.ord) x
    where exists (select 1 from public.products p where p.id = x.pid);
  if cardinality(v_ids) > 60 then raise exception 'Une collection contient 60 produits au maximum.' using errcode = 'P0001'; end if;
  if v_id is null then
    v_slug := lower(btrim(coalesce(p_slug, '')));
    if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) < 3 or length(v_slug) > 60 then raise exception 'Adresse invalide (lettres, chiffres et tirets, 3 à 60 caractères).' using errcode = 'P0001'; end if;
    while exists (select 1 from public.home_collections where slug = case when v_try = 1 then v_slug else left(v_slug, 56) || '-' || v_try end) loop v_try := v_try + 1; end loop;
    insert into public.home_collections (slug, title, subtitle) values (case when v_try = 1 then v_slug else left(v_slug, 56) || '-' || v_try end, v_title, nullif(btrim(coalesce(p_subtitle, '')), ''))
      returning id into v_id;
  else
    update public.home_collections set title = v_title, subtitle = nullif(btrim(coalesce(p_subtitle, '')), ''), updated_at = now() where id = v_id;
    if not found then raise exception 'Collection introuvable.' using errcode = 'P0001'; end if;
  end if;
  delete from public.home_collection_products where collection_id = v_id;
  insert into public.home_collection_products (collection_id, product_id, position)
    select v_id, u.pid, u.ord - 1 from unnest(v_ids) with ordinality as u(pid, ord);
  return v_id;
end $$;

create or replace function public.admin_set_collection_active(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.promotions_assert_admin();
  if p_active and not exists (select 1 from public.home_collection_products where collection_id = p_id) then
    raise exception 'Ajoutez au moins un produit avant d''activer la collection.' using errcode = 'P0001';
  end if;
  update public.home_collections set active = coalesce(p_active, false), updated_at = now() where id = p_id;
  if not found then raise exception 'Collection introuvable.' using errcode = 'P0001'; end if;
end $$;

create or replace function public.admin_delete_collection(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.promotions_assert_admin();
  delete from public.home_collections where id = p_id;
end $$;

revoke all on function public.public_active_collections(), public.admin_collections(), public.admin_save_collection(uuid, text, text, text, uuid[]),
  public.admin_set_collection_active(uuid, boolean), public.admin_delete_collection(uuid) from public, anon, authenticated;
grant execute on function public.public_active_collections() to anon, authenticated;
grant execute on function public.admin_collections(), public.admin_save_collection(uuid, text, text, text, uuid[]),
  public.admin_set_collection_active(uuid, boolean), public.admin_delete_collection(uuid) to authenticated;
commit;

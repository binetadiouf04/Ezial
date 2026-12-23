-- Ajouter des produits pour une boutique, SEULEMENT avec son autorisation (demande du 24 déc. 2026).
-- La boutique active l'autorisation depuis son espace vendeur (et peut la retirer à tout moment). Tant qu'elle est active,
-- un administrateur complet peut créer et modifier les produits de CETTE boutique (produits, variantes, photos) ; rien d'autre
-- (ni commandes, ni paiements, ni réglages). Chaque produit créé par l'administrateur est consigné.

create table if not exists public.shop_delegations (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  granted_by uuid references auth.users(id) on delete set null
);
alter table public.shop_delegations enable row level security;
revoke all on public.shop_delegations from anon, authenticated;

create table if not exists public.shop_delegation_log (
  id bigint generated always as identity primary key,
  shop_id uuid not null,
  admin_id uuid not null,
  action text not null,
  product_id uuid,
  created_at timestamptz not null default now()
);
alter table public.shop_delegation_log enable row level security;
revoke all on public.shop_delegation_log from anon, authenticated;

-- Droit d'écriture sur une boutique / un produit : le propriétaire, OU un administrateur complet quand la boutique a autorisé.
create or replace function public.rls_owns_shop(p_shop_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.shops s where s.id = p_shop_id and s.owner_id = (select auth.uid()))
      or (exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
          and exists (select 1 from public.shop_delegations d where d.shop_id = p_shop_id and d.revoked_at is null));
$$;
create or replace function public.rls_owns_product(p_product_id uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (
    select 1 from public.products p join public.shops s on s.id = p.shop_id
     where p.id = p_product_id
       and (s.owner_id = (select auth.uid())
            or (exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
                and exists (select 1 from public.shop_delegations d where d.shop_id = s.id and d.revoked_at is null))));
$$;

-- Le vendeur donne ou retire l'autorisation pour SA boutique.
create or replace function public.seller_set_admin_delegation(p_enabled boolean)
returns boolean language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_shop uuid;
begin
  if v_uid is null then raise exception 'Connexion requise.' using errcode = '42501'; end if;
  select s.id into v_shop from public.shops s where s.owner_id = v_uid order by s.created_at limit 1;
  if v_shop is null then raise exception 'Aucune boutique associée à ce compte.' using errcode = 'P0001'; end if;
  if coalesce(p_enabled, false) then
    insert into public.shop_delegations (shop_id, granted_at, revoked_at, granted_by) values (v_shop, now(), null, v_uid)
    on conflict (shop_id) do update set granted_at = now(), revoked_at = null, granted_by = v_uid;
  else
    update public.shop_delegations set revoked_at = now() where shop_id = v_shop and revoked_at is null;
  end if;
  return coalesce(p_enabled, false);
end $$;
revoke all on function public.seller_set_admin_delegation(boolean) from public, anon;
grant execute on function public.seller_set_admin_delegation(boolean) to authenticated;

create or replace function public.seller_admin_delegation()
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.shop_delegations d join public.shops s on s.id = d.shop_id
                  where s.owner_id = (select auth.uid()) and d.revoked_at is null);
$$;
revoke all on function public.seller_admin_delegation() from public, anon;
grant execute on function public.seller_admin_delegation() to authenticated;

-- Côté Admin : la boutique a-t-elle autorisé ?
create or replace function public.admin_has_delegation(p_shop uuid)
returns boolean language plpgsql stable security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.admins a where a.user_id = (select auth.uid())) then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  return exists (select 1 from public.shop_delegations d where d.shop_id = p_shop and d.revoked_at is null);
end $$;
revoke all on function public.admin_has_delegation(uuid) from public, anon;
grant execute on function public.admin_has_delegation(uuid) to authenticated;

-- Trace : produit créé par un administrateur dans la boutique d'un autre (n'empêche jamais l'ajout).
create or replace function ezial_private.log_admin_product_insert()
returns trigger language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := (select auth.uid());
begin
  begin
    if v_uid is not null and exists (select 1 from public.admins a where a.user_id = v_uid)
       and not exists (select 1 from public.shops s where s.id = new.shop_id and s.owner_id = v_uid) then
      insert into public.shop_delegation_log (shop_id, admin_id, action, product_id) values (new.shop_id, v_uid, 'product_created', new.id);
    end if;
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists trg_log_admin_product_insert on public.products;
create trigger trg_log_admin_product_insert after insert on public.products
  for each row execute function ezial_private.log_admin_product_insert();

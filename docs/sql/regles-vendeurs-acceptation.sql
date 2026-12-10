-- Ezial — acceptation des règles de vente et d'hygiène par les boutiques.
-- Chaque boutique doit lire et accepter la version en vigueur des règles
-- vendeurs (conditions générales, section « Vendeurs : règles de vente et
-- d'hygiène »). Ezial Pro affiche une fenêtre tant que ce n'est pas fait.
--
-- Ce script :
--   1. crée ezial_private.seller_rules_version() : version en vigueur
--      ('2026-12-10', identique à SELLER_RULES_VERSION dans
--      src/shared/sellerRules.js) ;
--   2. crée la table public.seller_rules_acceptances (une ligne par boutique
--      et par version), RLS activée : lecture par la propriétaire de la
--      boutique et par l'administration, aucune écriture directe ;
--   3. crée public.accept_seller_rules(p_version) : enregistre l'acceptation
--      pour les boutiques de l'appelant, seulement pour la version en vigueur ;
--   4. crée public.my_seller_rules_status() : {version, hasShop, accepted}.
-- Aucune donnée existante modifiée. Rejouable, une transaction.
-- Nouvelle version des règles : changer la date dans seller_rules_version()
-- ET dans src/shared/sellerRules.js ; toutes les boutiques devront réaccepter.
-- Retour arrière : docs/sql/regles-vendeurs-acceptation-retour.sql
begin;

-- 1. Version en vigueur.
create or replace function ezial_private.seller_rules_version() returns text
language sql immutable set search_path = '' as $$ select '2026-12-10'::text $$;
revoke all on function ezial_private.seller_rules_version() from public, anon, authenticated;

-- 2. Acceptations.
create table if not exists public.seller_rules_acceptances (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  version text not null,
  accepted_by uuid not null,
  accepted_at timestamptz not null default now(),
  unique (shop_id, version)
);
alter table public.seller_rules_acceptances enable row level security;
revoke all on public.seller_rules_acceptances from public, anon, authenticated;
grant select on public.seller_rules_acceptances to authenticated;
grant all on public.seller_rules_acceptances to service_role;

drop policy if exists seller_rules_acceptances_owner_select on public.seller_rules_acceptances;
create policy seller_rules_acceptances_owner_select on public.seller_rules_acceptances for select to authenticated
  using (exists (select 1 from public.shops s where s.id = seller_rules_acceptances.shop_id and s.owner_id = (select auth.uid())));
drop policy if exists seller_rules_acceptances_admin_select on public.seller_rules_acceptances;
create policy seller_rules_acceptances_admin_select on public.seller_rules_acceptances for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid()))
    or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)));

-- 3. Acceptation (seule voie d'écriture).
create or replace function public.accept_seller_rules(p_version text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_version text := ezial_private.seller_rules_version();
begin
  if v_uid is null then raise exception 'Connexion requise.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.shops s where s.owner_id = v_uid and s.status is distinct from 'deleted') then
    raise exception 'Aucune boutique associée à ce compte.' using errcode = 'P0001';
  end if;
  if p_version is distinct from v_version then
    raise exception 'Les règles ont été mises à jour : rechargez la page pour lire la nouvelle version.' using errcode = 'P0001';
  end if;
  insert into public.seller_rules_acceptances (shop_id, version, accepted_by)
    select s.id, v_version, v_uid from public.shops s where s.owner_id = v_uid and s.status is distinct from 'deleted'
    on conflict (shop_id, version) do nothing;
  return jsonb_build_object('version', v_version, 'accepted', true);
end; $$;
revoke all on function public.accept_seller_rules(text) from public, anon;
grant execute on function public.accept_seller_rules(text) to authenticated;

-- 4. État pour l'appelant : accepted = toutes ses boutiques ont accepté la version en vigueur.
create or replace function public.my_seller_rules_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_version text := ezial_private.seller_rules_version();
  v_has_shop boolean;
  v_missing boolean;
begin
  select exists (select 1 from public.shops s where s.owner_id = v_uid and s.status is distinct from 'deleted') into v_has_shop;
  select exists (
    select 1 from public.shops s
     where s.owner_id = v_uid and s.status is distinct from 'deleted'
       and not exists (select 1 from public.seller_rules_acceptances a where a.shop_id = s.id and a.version = v_version)
  ) into v_missing;
  return jsonb_build_object('version', v_version, 'hasShop', coalesce(v_has_shop, false),
    'accepted', coalesce(v_has_shop, false) and not coalesce(v_missing, true));
end; $$;
revoke all on function public.my_seller_rules_status() from public, anon;
grant execute on function public.my_seller_rules_status() to authenticated;

commit;

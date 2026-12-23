-- BROUILLON : ni testé ni appliqué en production (travail interrompu le 23 déc. 2026). À tester dans une transaction annulée avant toute application.
-- Masquer une boutique depuis l'Admin (demande du 23 déc. 2026).
-- Une boutique masquée n'apparaît plus au public (liste, recherche, page, plan du site). Le masquage vaut pour une boutique
-- dont les informations ne sont pas complètes et qui n'a aucun produit en vente : il se lève TOUT SEUL dès que
-- (a) logo + description + téléphone sont renseignés, ou (b) un produit est mis en vente.

alter table public.shops add column if not exists hidden_at timestamptz;

-- 1. Visibilité publique : une boutique masquée n'est plus lisible par les visiteurs et les clients
--    (son propriétaire et les administrateurs la voient toujours, par leurs propres règles).
drop policy if exists "Anyone can view active shops" on public.shops;
create policy "Anyone can view active shops" on public.shops for select to anon, authenticated
  using (status = 'active' and hidden_at is null);

-- 2. Un vendeur ne peut ni se masquer ni se démasquer (colonne verrouillée comme is_official), sauf par les deux règles automatiques ci-dessous.
do $$
declare d text;
begin
  d := pg_get_functiondef('ezial_private.lock_shop_privileged_columns'::regproc);
  if position('hidden_at' in d) = 0 then
    if (length(d) - length(replace(d, E'    if new.suspension_reason is not null then new.suspension_reason := null; end if;\n', ''))) <> length(E'    if new.suspension_reason is not null then new.suspension_reason := null; end if;\n')
       or (length(d) - length(replace(d, E'    if new.owner_id is distinct from old.owner_id then v_blocked := array_append(v_blocked, ''owner_id''); new.owner_id := old.owner_id; end if;\n', ''))) <> length(E'    if new.owner_id is distinct from old.owner_id then v_blocked := array_append(v_blocked, ''owner_id''); new.owner_id := old.owner_id; end if;\n') then
      raise exception 'Repère introuvable ou non unique dans lock_shop_privileged_columns.';
    end if;
    d := replace(d, E'    if new.suspension_reason is not null then new.suspension_reason := null; end if;\n',
      E'    if new.suspension_reason is not null then new.suspension_reason := null; end if;\n    if new.hidden_at is not null then new.hidden_at := null; end if;\n');
    d := replace(d, E'    if new.owner_id is distinct from old.owner_id then v_blocked := array_append(v_blocked, ''owner_id''); new.owner_id := old.owner_id; end if;\n',
      E'    if new.owner_id is distinct from old.owner_id then v_blocked := array_append(v_blocked, ''owner_id''); new.owner_id := old.owner_id; end if;\n    if new.hidden_at is distinct from old.hidden_at and coalesce(current_setting(''ezial.shop_unhide'', true), '''') <> ''1'' then v_blocked := array_append(v_blocked, ''hidden_at''); new.hidden_at := old.hidden_at; end if;\n');
    execute d;
  end if;
end $$;

-- 3. Démasquage automatique (a) : informations complètes (logo, description, téléphone).
create or replace function ezial_private.shop_unhide_when_complete()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if old.hidden_at is not null and new.hidden_at is not null
     and coalesce(new.logo_url, '') <> '' and coalesce(new.description, '') <> '' and coalesce(new.phone, '') <> '' then
    new.hidden_at := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_shop_unhide_when_complete on public.shops;
create trigger trg_shop_unhide_when_complete before update on public.shops
  for each row execute function ezial_private.shop_unhide_when_complete();   -- nom classé après trg_lock_shop_privileged_columns : passe en dernier

-- 4. Démasquage automatique (b) : un produit est mis en vente.
create or replace function ezial_private.shop_unhide_on_active_product()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  perform set_config('ezial.shop_unhide', '1', true);
  update public.shops set hidden_at = null where id = new.shop_id and hidden_at is not null;
  perform set_config('ezial.shop_unhide', '', true);
  return null;
end $$;
drop trigger if exists trg_shop_unhide_on_active_product on public.products;
create trigger trg_shop_unhide_on_active_product after insert or update of status on public.products
  for each row when (new.status = 'active') execute function ezial_private.shop_unhide_on_active_product();

-- 5. Bouton de l'Admin.
create or replace function public.admin_set_shop_hidden(p_shop uuid, p_hidden boolean)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  v_uid uuid := (select auth.uid());
  s public.shops;
begin
  if v_uid is null or not exists (select 1 from public.admins a where a.user_id = v_uid) then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  select * into s from public.shops where id = p_shop;
  if not found then raise exception 'Boutique introuvable.' using errcode = 'P0001'; end if;
  if coalesce(p_hidden, false) then
    if s.is_official then raise exception 'La boutique officielle ne peut pas être masquée.' using errcode = 'P0001'; end if;
    if exists (select 1 from public.products p where p.shop_id = p_shop and p.status = 'active') then
      raise exception 'Cette boutique a déjà des produits en vente : elle ne peut pas être masquée.' using errcode = 'P0001';
    end if;
    if coalesce(s.logo_url, '') <> '' and coalesce(s.description, '') <> '' and coalesce(s.phone, '') <> '' then
      raise exception 'Les informations de cette boutique sont complètes : elle ne peut pas être masquée.' using errcode = 'P0001';
    end if;
    update public.shops set hidden_at = coalesce(hidden_at, now()) where id = p_shop;
  else
    update public.shops set hidden_at = null where id = p_shop;
  end if;
  return jsonb_build_object('hidden', coalesce(p_hidden, false));
end $$;
revoke all on function public.admin_set_shop_hidden(uuid, boolean) from public, anon;
grant execute on function public.admin_set_shop_hidden(uuid, boolean) to authenticated;

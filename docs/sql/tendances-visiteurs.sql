-- Tendances : les visiteurs non connectés comptent aussi (demande de la personne, 16 déc. 2026 :
-- « tout le monde compte parce qu'il y aura rarement des gens connectés »).
-- Un visiteur est reconnu par un identifiant aléatoire gardé sur son appareil (aucune donnée personnelle).
-- Même règle que pour les clients connectés : une ligne au plus par visiteur, produit, type et jour (heure de Dakar).
-- Garde-fous contre le gonflage : 200 interactions par jour et par visiteur, et au plus 300 interactions
-- anonymes par produit, type et jour. Administrateurs, testeurs et propriétaires restent ignorés
-- (connectés). Idempotent. Retour : tendances-visiteurs-retour.sql.
begin;

alter table public.product_interactions add column if not exists visitor_id text;
alter table public.product_interactions alter column user_id drop not null;
alter table public.product_interactions drop constraint if exists product_interactions_who;
alter table public.product_interactions add constraint product_interactions_who
  check (user_id is not null or (visitor_id is not null and visitor_id ~ '^[A-Za-z0-9-]{16,64}$'));
alter table public.product_interactions drop constraint if exists product_interactions_once_a_day;
create unique index if not exists product_interactions_once_a_day_idx
  on public.product_interactions ((coalesce(user_id::text, 'v:' || visitor_id)), product_id, kind, day);
create index if not exists product_interactions_anon_day_idx
  on public.product_interactions (product_id, kind, day) where user_id is null;

drop function if exists public.record_product_interaction(uuid, text);
create or replace function public.record_product_interaction(p_product_id uuid, p_kind text, p_visitor text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day date := (now() at time zone 'Africa/Dakar')::date;
  v_visitor text := case when v_uid is null then p_visitor end;
begin
  if p_product_id is null or p_kind is null or p_kind not in ('view', 'cart') then return false; end if;
  if v_uid is null and (v_visitor is null or v_visitor !~ '^[A-Za-z0-9-]{16,64}$') then return false; end if;
  if v_uid is not null and ezial_private.is_internal_account(v_uid) then return false; end if;
  -- Produit en vente d'une boutique active, et jamais le propriétaire (aperçu vendeur).
  if not exists (
    select 1 from public.products p join public.shops s on s.id = p.shop_id
     where p.id = p_product_id and p.status = 'active' and p.archived_at is null
       and s.status = 'active' and s.owner_id is distinct from v_uid
  ) then return false; end if;
  -- Anti-abus : 200 interactions par jour et par compte ou visiteur.
  if v_uid is not null then
    if (select count(*) from public.product_interactions i where i.user_id = v_uid and i.day = v_day) >= 200 then return false; end if;
  else
    if (select count(*) from public.product_interactions i where i.user_id is null and i.visitor_id = v_visitor and i.day = v_day) >= 200 then return false; end if;
    -- Au plus 300 interactions anonymes par produit, type et jour.
    if (select count(*) from public.product_interactions i where i.user_id is null and i.product_id = p_product_id and i.kind = p_kind and i.day = v_day) >= 300 then return false; end if;
  end if;
  insert into public.product_interactions (product_id, user_id, visitor_id, kind, day)
  values (p_product_id, v_uid, v_visitor, p_kind, v_day)
  on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.record_product_interaction(uuid, text, text) from public;
grant execute on function public.record_product_interaction(uuid, text, text) to anon, authenticated;

commit;

-- Retour : seuls les clients connectés comptent de nouveau. Refusé s'il existe des interactions de visiteurs
-- (rien n'est supprimé en silence ; les effacer d'abord si c'est voulu).
begin;
do $chk$
declare v_n bigint := 0;
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'product_interactions' and column_name = 'visitor_id') then
    execute 'select count(*) from public.product_interactions where user_id is null' into v_n;
    if v_n > 0 then raise exception 'Retour arrière refusé : % interactions de visiteurs existent.', v_n; end if;
  end if;
end $chk$;
drop function if exists public.record_product_interaction(uuid, text, text);
drop index if exists public.product_interactions_once_a_day_idx;
drop index if exists public.product_interactions_anon_day_idx;
alter table public.product_interactions drop constraint if exists product_interactions_who;
alter table public.product_interactions drop column if exists visitor_id;
alter table public.product_interactions alter column user_id set not null;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname = 'product_interactions_once_a_day') then
    alter table public.product_interactions add constraint product_interactions_once_a_day unique (user_id, product_id, kind, day);
  end if;
end $c$;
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
  if not exists (
    select 1 from public.products p join public.shops s on s.id = p.shop_id
     where p.id = p_product_id and p.status = 'active' and p.archived_at is null
       and s.status = 'active' and s.owner_id is distinct from v_uid
  ) then return false; end if;
  if (select count(*) from public.product_interactions i where i.user_id = v_uid and i.day = v_day) >= 200 then return false; end if;
  insert into public.product_interactions (product_id, user_id, kind, day)
  values (p_product_id, v_uid, p_kind, v_day)
  on conflict on constraint product_interactions_once_a_day do nothing;
  return found;
end;
$$;
revoke all on function public.record_product_interaction(uuid, text) from public, anon;
grant execute on function public.record_product_interaction(uuid, text) to authenticated;
commit;

-- Signalements de boutiques par les clients (11 déc. 2026).
-- Le bouton « Signaler la boutique » (src/components/ShopReportModal.tsx,
-- src/lib/supabaseShopReports.ts) écrivait dans public.shop_reports, table
-- jamais créée en production : chaque signalement échouait.
--
-- Règles :
--  * un client connecté peut signaler une boutique active, en son nom seulement ;
--  * seuls les administrateurs lisent les signalements (jamais la boutique visée,
--    jamais les autres clients) ; personne ne les modifie ni ne les supprime
--    depuis le site ;
--  * au plus 3 signalements par client et par boutique sur 24 h (anti-abus).
-- Idempotent. Retour : signalements-boutiques-retour.sql.

create table if not exists public.shop_reports (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('contrefait', 'trompeur', 'comportement', 'autre')),
  details text check (details is null or char_length(details) <= 1000),
  created_at timestamptz not null default now()
);

create index if not exists shop_reports_shop_idx on public.shop_reports (shop_id, created_at desc);
create index if not exists shop_reports_reporter_idx on public.shop_reports (reporter_id);

alter table public.shop_reports enable row level security;

revoke all on public.shop_reports from anon, authenticated;
grant select, insert on public.shop_reports to authenticated;

drop policy if exists shop_reports_insert_own on public.shop_reports;
create policy shop_reports_insert_own on public.shop_reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and exists (select 1 from public.shops s where s.id = shop_id and s.status = 'active')
  );

drop policy if exists shop_reports_admin_select on public.shop_reports;
create policy shop_reports_admin_select on public.shop_reports
  for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));

-- Anti-abus : 3 signalements maximum par client et par boutique sur 24 h.
create or replace function ezial_private.shop_reports_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shop_reports r
       where r.reporter_id = new.reporter_id and r.shop_id = new.shop_id
         and r.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Vous avez déjà signalé cette boutique. Notre équipe examine votre signalement.'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function ezial_private.shop_reports_rate_limit() from public;

drop trigger if exists shop_reports_rate_limit on public.shop_reports;
create trigger shop_reports_rate_limit
  before insert on public.shop_reports
  for each row execute function ezial_private.shop_reports_rate_limit();

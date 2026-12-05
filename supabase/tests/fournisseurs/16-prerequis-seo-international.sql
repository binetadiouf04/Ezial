-- Prérequis du banc pour international-5-seo.sql : état de reconstruction SEO et colonne created_at des produits,
-- tels qu'en production (ezial_private.seo_rebuild_state, ezial_private.mark_catalog_changed).
create table if not exists ezial_private.seo_rebuild_state (
  id boolean primary key default true check (id), catalog_changed_at timestamptz, last_build_requested_at timestamptz,
  builds_day date, builds_count integer default 0);
insert into ezial_private.seo_rebuild_state (id) values (true) on conflict do nothing;
create or replace function ezial_private.mark_catalog_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update ezial_private.seo_rebuild_state
  set catalog_changed_at = now()
  where id
    and (catalog_changed_at is null
         or (last_build_requested_at is not null and catalog_changed_at <= last_build_requested_at));
  return null;
end; $$;
alter table public.products add column if not exists created_at timestamptz default now();

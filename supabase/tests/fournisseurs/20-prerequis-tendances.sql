-- Prérequis du banc pour tendances-point-de-depart.sql et stock-ezial-21-decembre.sql :
-- objets de production absents du schéma simplifié (favoris, slug des produits) et
-- product_popularity() telle qu'en production avant le 15 déc. 2026. Idempotent.
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);
alter table public.products add column if not exists slug text;
update public.products set slug = 'parfum-test' where id = '00000000-0000-4000-8000-0000000000e9' and slug is null;
\i ../../../docs/sql/tendances-point-de-depart-retour.sql

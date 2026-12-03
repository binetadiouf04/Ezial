-- Banc : tables et fonctions de versement des vendeurs, telles qu'en production (3 déc. 2026), absentes du schéma simplifié.
create table if not exists public.seller_payout_methods (
  id uuid primary key default gen_random_uuid(), shop_id uuid not null, provider text not null, phone text not null,
  holder_name text, extra jsonb, status text not null default 'pending_review', consent_given_at timestamptz,
  submitted_by uuid, submitted_at timestamptz default now(), reviewed_by uuid, reviewed_at timestamptz, review_note text);
create table if not exists public.seller_payouts (
  id uuid primary key default gen_random_uuid(), shop_id uuid not null, payout_method_id uuid not null, provider text not null,
  recipient_phone text not null, amount integer not null, status text not null default 'scheduled', block_reason text,
  idempotency_key text not null unique, provider_reference text, attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(), last_error text, sent_at timestamptz, completed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
-- Production : choix du moyen de versement (celui du paiement du client si la boutique l'a, sinon Wave en priorité).
create or replace function ezial_private.payout_provider_for_sale(p_shop_id uuid, p_order_id uuid)
 returns text language sql stable security definer set search_path to '' as $function$
  with paid as (
    select pt.provider from public.payment_transactions pt where pt.order_id = p_order_id and pt.status = 'confirmed' limit 1
  ), accounts as (
    select distinct pm.provider from public.seller_payout_methods pm
     where pm.shop_id = p_shop_id and pm.status in ('approved', 'pending_review')
  )
  select coalesce(
    (select a.provider from accounts a join paid on paid.provider = a.provider),
    (select a.provider from accounts a order by case a.provider when 'wave' then 0 else 1 end limit 1));
$function$;
-- pg_net simulé : les appels sont enregistrés (aucun réseau).
create schema if not exists net;
create table if not exists net.calls (id bigserial primary key, url text, at timestamptz default now());
create or replace function net.http_post(url text, headers jsonb default '{}'::jsonb, body jsonb default '{}'::jsonb, timeout_milliseconds integer default 5000)
 returns bigint language sql as $$ insert into net.calls (url) values (url) returning id $$;
grant usage on schema net to public; grant all on net.calls to public; grant usage on sequence net.calls_id_seq to public;

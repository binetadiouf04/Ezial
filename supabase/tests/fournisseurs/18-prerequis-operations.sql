-- Prérequis du banc pour operations-1-acces-tickets.sql : colonnes d'auth.users utilisées (courriel, confirmation,
-- dernière connexion), comptes de test : a1 = compte principal (ezialpro@hotmail.com), d1 = personne invitée (courriel
-- confirmé), d2 = courriel non confirmé, c1 / c2 = clientes.
alter table auth.users add column if not exists email text, add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz;
insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000d1'), ('00000000-0000-4000-8000-0000000000d2'), ('00000000-0000-4000-8000-0000000000c2') on conflict do nothing;
update auth.users set email = 'ezialpro@hotmail.com', email_confirmed_at = now() where id = '00000000-0000-4000-8000-0000000000a1';
update auth.users set email = 'aide.ops@test.sn', email_confirmed_at = now() where id = '00000000-0000-4000-8000-0000000000d1';
update auth.users set email = 'pas.confirme@test.sn', email_confirmed_at = null where id = '00000000-0000-4000-8000-0000000000d2';
update auth.users set email = 'cliente@test.sn', email_confirmed_at = now() where id = '00000000-0000-4000-8000-0000000000c1';
update auth.users set email = 'autre.cliente@test.sn', email_confirmed_at = now() where id = '00000000-0000-4000-8000-0000000000c2';
insert into public.admins (user_id) values ('00000000-0000-4000-8000-0000000000a1') on conflict do nothing;
-- Colonnes de production utilisées par les tickets, absentes du schéma simplifié du banc.
alter table public.delivery_missions add column if not exists incident text, add column if not exists accepted_at timestamptz,
  add column if not exists picked_up_at timestamptz, add column if not exists delivered_at timestamptz, add column if not exists proof_photo_path text;
alter table public.orders add column if not exists preferred_delivery_date date;
alter table public.delivery_missions add column if not exists created_at timestamptz default now();
alter table public.order_items add column if not exists created_at timestamptz default now(), add column if not exists product_reference text,
  add column if not exists image_url text, add column if not exists selected_options jsonb, add column if not exists waist_cm numeric;
alter table public.order_shops add column if not exists route_sequence integer, add column if not exists scheduled_date date, add column if not exists scheduled_window text;
alter table public.shops add column if not exists phone text, add column if not exists address_text text, add column if not exists neighborhood text;
alter table public.profiles add column if not exists first_name text, add column if not exists last_name text, add column if not exists phone text;

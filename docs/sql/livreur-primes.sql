-- Primes aux livreurs, données depuis l'admin (demande de la personne, 30 déc. 2026). La prime s'ajoute au solde disponible du livreur,
-- qui la voit comme une prime (« Mes gains » + notification) et la retire avec le reste. Rien ne part tout seul.
-- À exécuter AVANT admin-solde-livreurs.sql. Idempotent. Annuler une prime : seulement tant que le livreur ne l'a pas retirée.
create table if not exists public.driver_bonuses (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles(id),
  amount integer not null check (amount between 100 and 50000),
  note text check (char_length(note) <= 120),
  request_id uuid not null unique,          -- un double appui ne donne jamais deux primes
  created_by uuid not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by uuid
);
create index if not exists driver_bonuses_driver on public.driver_bonuses (driver_id, created_at desc);
alter table public.driver_bonuses enable row level security;   -- aucune règle : lecture et écriture par les fonctions seulement
revoke all on public.driver_bonuses from public, anon, authenticated;

create or replace function ezial_private.driver_wallet_numbers(p_driver uuid)
returns table(earned bigint, pending_gains bigint, reserved bigint, withdrawn bigint, available bigint, week bigint, year bigint)
language sql stable security definer set search_path to '' as $$
  with m as (select status, greatest(coalesce(driver_earning, 0), 0) as e, delivered_at from public.delivery_missions where driver_id = p_driver
             union all   -- une prime compte comme une livraison faite le jour où elle est donnée
             select 'delivered', amount, created_at from public.driver_bonuses where driver_id = p_driver and cancelled_at is null),
       w as (select status, amount from public.driver_withdrawals where driver_id = p_driver)
  select (select coalesce(sum(e), 0) from m where status = 'delivered'),
         (select coalesce(sum(e), 0) from m where status in ('accepted', 'picking_up', 'out_for_delivery')),
         (select coalesce(sum(amount), 0) from w where status in ('requested', 'processing', 'unknown')),
         (select coalesce(sum(amount), 0) from w where status = 'succeeded'),
         (select coalesce(sum(e), 0) from m where status = 'delivered')
           - (select coalesce(sum(amount), 0) from w where status in ('requested', 'processing', 'unknown', 'succeeded')),
         (select coalesce(sum(e), 0) from m where status = 'delivered' and delivered_at >= date_trunc('week', now() at time zone 'Africa/Dakar') at time zone 'Africa/Dakar'),
         (select coalesce(sum(e), 0) from m where status = 'delivered' and delivered_at >= date_trunc('year', now() at time zone 'Africa/Dakar') at time zone 'Africa/Dakar');
$$;

create or replace function ezial_private.driver_bonus_list(p_driver uuid) returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'amount', b.amount, 'note', b.note, 'at', b.created_at) order by b.created_at desc), '[]'::jsonb)
    from (select * from public.driver_bonuses where driver_id = p_driver and cancelled_at is null order by created_at desc limit 50) b;
$$;
revoke all on function ezial_private.driver_bonus_list(uuid) from public, anon, authenticated;

create or replace function public.driver_wallet()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v uuid := ezial_private.assert_driver(); n record; s public.payment_settings;
begin
  select * into n from ezial_private.driver_wallet_numbers(v);
  select * into s from public.payment_settings where id;
  return jsonb_build_object(
    'available', n.available, 'pendingGains', n.pending_gains, 'reserved', n.reserved, 'withdrawn', n.withdrawn, 'earned', n.earned,
    'week', n.week, 'year', n.year, 'bonuses', ezial_private.driver_bonus_list(v),
    'enabled', coalesce(s.driver_withdrawals_enabled, false), 'min', s.driver_withdrawal_min_fcfa, 'max', s.driver_withdrawal_max_fcfa,
    'method', (select jsonb_build_object('phone', m.phone, 'provider', m.provider) from public.driver_payout_methods m where m.driver_id = v and m.status = 'approved'),
    'pendingMethod', (select jsonb_build_object('phone', m.phone, 'submittedAt', m.submitted_at) from public.driver_payout_methods m where m.driver_id = v and m.status = 'pending_review'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'amount', w.amount, 'status', w.status, 'phone', w.recipient_phone,
                 'createdAt', w.created_at, 'completedAt', w.completed_at) order by w.created_at desc)
               from (select * from public.driver_withdrawals where driver_id = v order by created_at desc limit 50) w), '[]'::jsonb));
end $$;

create or replace function public.admin_give_driver_bonus(p_driver_id uuid, p_amount integer, p_note text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare b public.driver_bonuses; v_note text := nullif(btrim(left(coalesce(p_note, ''), 120)), '');
begin
  perform ezial_private.assert_admin();
  if p_request_id is null then raise exception 'Demande invalide.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount < 100 or p_amount > 50000 then raise exception 'Prime entre 100 et 50 000 FCFA.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.profiles p where p.id = p_driver_id and p.role = 'driver') then raise exception 'Livreur introuvable.' using errcode = 'P0001'; end if;
  insert into public.driver_bonuses (driver_id, amount, note, request_id, created_by) values (p_driver_id, p_amount, v_note, p_request_id, (select auth.uid()))
  on conflict (request_id) do nothing returning * into b;
  if b.id is null then return jsonb_build_object('duplicate', true); end if;
  perform ezial_private.audit('admin', 'driver_bonus_given', 'driver_bonus', b.id, jsonb_build_object('driver', p_driver_id, 'amount', p_amount, 'note', v_note));
  perform public.notify_user(p_driver_id, 'driver_bonus', 'Vous avez reçu une prime', 'Prime de ' || ezial_private.fcfa(p_amount) || coalesce(' : ' || v_note, '') || '. Elle est dans votre solde.',
    '/pro/driver/gains', null, null, null, null);
  return jsonb_build_object('duplicate', false, 'id', b.id);
end $$;

create or replace function public.admin_cancel_driver_bonus(p_id uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare b public.driver_bonuses; v_available bigint;
begin
  perform ezial_private.assert_admin();
  select * into b from public.driver_bonuses where id = p_id;
  if b.id is null then raise exception 'Prime introuvable.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('driver-withdrawal:' || b.driver_id, 0));   -- même verrou que le retrait du livreur
  select * into b from public.driver_bonuses where id = p_id for update;
  if b.cancelled_at is not null then return; end if;
  select n.available into v_available from ezial_private.driver_wallet_numbers(b.driver_id) n;
  if v_available < b.amount then raise exception 'Prime déjà retirée par le livreur : elle ne peut plus être annulée.' using errcode = 'P0001'; end if;
  update public.driver_bonuses set cancelled_at = now(), cancelled_by = (select auth.uid()) where id = b.id;
  perform ezial_private.audit('admin', 'driver_bonus_cancelled', 'driver_bonus', b.id, jsonb_build_object('driver', b.driver_id, 'amount', b.amount));
end $$;
revoke all on function public.admin_give_driver_bonus(uuid, integer, text, uuid) from public, anon;
revoke all on function public.admin_cancel_driver_bonus(uuid) from public, anon;
grant execute on function public.admin_give_driver_bonus(uuid, integer, text, uuid) to authenticated;
grant execute on function public.admin_cancel_driver_bonus(uuid) to authenticated;

-- « Mon solde » (demande de la personne, 31 déc. 2026) : voir ce qu'elle peut retirer sur Wave et Orange Money, et le
-- transférer elle-même vers SON numéro, quand elle le décide. 100 000 FCFA maximum par jour, tous comptes confondus.
--
-- TOUT EST ÉTEINT À L'EXÉCUTION : owner_wallet_settings.transfers_enabled = false. Aucun transfert ne peut être demandé ni
-- envoyé avant « mon-solde-allumer.sql » (seulement après son accord et un petit transfert d'essai).
--
-- Solde d'un compte = encaissé − envoyé PAR LE SITE (référence Wave / Orange) − frais. Ce qui a été payé à la main n'est pas
-- déduit : elle l'a avancé avec son propre argent. Elle peut corriger avec le vrai solde lu dans l'application (repère daté).
-- Disponible = solde − ce qui est dû (boutiques, fournisseurs, livreurs, livraisons en cours, remboursements).
-- Garanties : une seule personne (owner_id), numéros fixés ici, un transfert à la fois, jamais de renvoi automatique,
-- un résultat incertain garde l'argent réservé jusqu'à vérification.
-- Aucune fonction existante n'est modifiée. Idempotente. Retour : mon-solde-retour.sql.
begin;

create table if not exists public.owner_wallet_settings (
  id boolean primary key default true check (id),
  owner_id uuid not null,
  transfers_enabled boolean not null default false,
  daily_max_fcfa integer not null default 100000 check (daily_max_fcfa between 1 and 100000),
  wave_phone text not null check (wave_phone ~ '^\+2217\d{8}$'),
  orange_phone text not null check (orange_phone ~ '^\+2217\d{8}$'),
  updated_at timestamptz not null default now());
insert into public.owner_wallet_settings (owner_id, wave_phone, orange_phone)
  values ('8823587e-e9dd-433b-b459-ec95dd419fca', '+221711055252', '+221711055252') on conflict (id) do nothing;

create table if not exists public.owner_transfers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  provider text not null check (provider in ('wave', 'orange_money')),
  recipient_phone text not null,
  amount integer not null check (amount > 0),
  status text not null default 'requested' check (status in ('requested', 'processing', 'unknown', 'succeeded', 'failed')),
  idempotency_key text not null unique,
  provider_reference text, provider_fee integer, last_error text, resolved_by uuid,
  created_at timestamptz not null default now(), sent_at timestamptz, completed_at timestamptz, updated_at timestamptz not null default now());
create unique index if not exists owner_transfers_one_open on public.owner_transfers ((true)) where status in ('requested', 'processing', 'unknown');
create unique index if not exists owner_transfers_provider_ref on public.owner_transfers (provider, provider_reference) where provider_reference is not null;

-- Vrai solde lu dans l'application : le calcul repart de ce repère.
create table if not exists public.owner_balance_checks (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('wave', 'orange_money')),
  real_balance integer not null check (real_balance >= 0),
  flow_at_check integer not null,
  created_by uuid not null, created_at timestamptz not null default now());

alter table public.owner_wallet_settings enable row level security;
alter table public.owner_transfers enable row level security;
alter table public.owner_balance_checks enable row level security;
revoke all on public.owner_wallet_settings, public.owner_transfers, public.owner_balance_checks from anon, authenticated;

create or replace function ezial_private.assert_owner() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := (select auth.uid());
begin
  if v is null or not exists (select 1 from public.owner_wallet_settings s join public.admins a on a.user_id = s.owner_id where s.owner_id = v) then
    raise exception 'Réservé à la propriétaire d''Ezial.' using errcode = '42501';
  end if;
  return v;
end $$;

-- Mouvements réels du compte, vus par le site (frais : 1 % à l'encaissement ; envois : 1 % Wave, 0,8 % Orange Money).
create or replace function ezial_private.owner_account_flow(p_provider text) returns integer language sql stable security definer set search_path = '' as $$
  with i as (
    select coalesce((select sum(amount) from public.payment_transactions where provider = p_provider and status = 'confirmed'), 0)
         + coalesce((select sum(amount) from public.subscription_payment_attempts where provider = p_provider and status = 'confirmed'), 0) as total),
  o as (
    select coalesce((select sum(amount) from public.seller_payouts where provider = p_provider and status = 'succeeded' and provider_reference is not null), 0)
         + coalesce((select sum(amount) from public.supplier_payouts where provider = p_provider and status = 'paid' and provider_reference is not null), 0)
         + coalesce((select sum(amount) from public.driver_withdrawals where provider = p_provider and status = 'succeeded' and provider_reference is not null), 0)
         + coalesce((select sum(amount) from public.customer_refunds where provider = p_provider and status = 'paid' and provider_reference is not null), 0)
         + coalesce((select sum(amount) from public.owner_transfers where provider = p_provider and status in ('requested', 'processing', 'unknown', 'succeeded')), 0) as total)
  select (i.total - ceil(i.total * 0.01) - o.total - ceil(o.total * case when p_provider = 'wave' then 0.01 else 0.008 end))::integer from i, o;
$$;

create or replace function ezial_private.owner_account_balance(p_provider text) returns integer language sql stable security definer set search_path = '' as $$
  select coalesce((select c.real_balance + ezial_private.owner_account_flow(p_provider) - c.flow_at_check
                     from public.owner_balance_checks c where c.provider = p_provider order by c.created_at desc limit 1),
                  ezial_private.owner_account_flow(p_provider));
$$;

-- Ce qui est dû sur ce compte et ne doit jamais être retiré.
create or replace function ezial_private.owner_account_due(p_provider text)
returns table (shops integer, suppliers integer, drivers integer, deliveries integer, refunds integer) language sql stable security definer set search_path = '' as $$
  with live as (
    select o.id, o.delivery_fee, o.status, (select t.provider from public.payment_transactions t where t.order_id = o.id and t.status = 'confirmed' limit 1) as provider
      from public.orders o where o.payment_status = 'paid' and o.status <> 'cancelled' and not ezial_private.order_is_collab(o.id))
  select
    (select coalesce(sum(st.net_amount), 0)::integer from public.seller_transactions st join live l on l.id = st.order_id join public.shops sh on sh.id = st.shop_id
      where st.type = 'sale' and st.status not in ('paid', 'cancelled') and not coalesce(sh.is_official, false)
        and coalesce(ezial_private.payout_provider_for_sale(st.shop_id, st.order_id), l.provider, 'wave') = p_provider),
    (select coalesce(sum(coalesce(p.amount, ezial_private.supplier_payout_amount(r.id), 0)), 0)::integer
       from public.supplier_requests r join live l on l.id = r.order_id
       left join lateral (select x.amount, x.provider from public.supplier_payouts x where x.supplier_request_id = r.id and x.status not in ('failed', 'cancelled', 'paid') order by x.created_at desc limit 1) p on true
      where r.status not in ('cancelled', 'unavailable') and not exists (select 1 from public.supplier_payouts x where x.supplier_request_id = r.id and x.status = 'paid')
        and coalesce(nullif(p.provider, 'manual'), ezial_private.supplier_provider_for_order(r.supplier_id, r.order_id), l.provider, 'wave') = p_provider),
    (select coalesce(sum(n.available + n.reserved), 0)::integer
       from (select driver_id from public.delivery_missions where driver_id is not null union select driver_id from public.driver_bonuses) d
      cross join lateral ezial_private.driver_wallet_numbers(d.driver_id) n
      where coalesce((select m.provider from public.driver_payout_methods m where m.driver_id = d.driver_id and m.status = 'approved'), 'wave') = p_provider),
    (select coalesce(sum(greatest(l.delivery_fee, (select coalesce(sum(m.driver_earning), 0) from public.delivery_missions m where m.order_id = l.id and m.status <> 'cancelled'))), 0)::integer
       from live l where l.status not in ('delivered', 'completed') and coalesce(l.provider, 'wave') = p_provider
        and not exists (select 1 from public.delivery_missions m where m.order_id = l.id and m.status = 'delivered')),
    (select coalesce(sum(c.amount), 0)::integer from public.customer_refunds c where c.status not in ('paid', 'cancelled')
        and coalesce(nullif(c.provider, 'manual'), 'wave') = p_provider);
$$;

-- Plus grand montant transférable, frais d'envoi compris (dus et transfert), jamais négatif.
create or replace function ezial_private.owner_available(p_provider text) returns integer language sql stable security definer set search_path = '' as $$
  select greatest(0, floor((ezial_private.owner_account_balance(p_provider)
           - (d.shops + d.suppliers + d.drivers + d.deliveries + d.refunds) * r.k) / r.k))::integer
    from ezial_private.owner_account_due(p_provider) d, (select case when p_provider = 'wave' then 1.01 else 1.008 end as k) r;
$$;
create or replace function ezial_private.owner_used_today() returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0)::integer from public.owner_transfers where status <> 'failed'
     and created_at >= date_trunc('day', now() at time zone 'Africa/Dakar') at time zone 'Africa/Dakar';
$$;

create or replace function public.admin_owner_wallet() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.owner_wallet_settings; v_sales jsonb;
begin
  perform ezial_private.assert_owner();
  select * into s from public.owner_wallet_settings where id;
  -- Chiffre d'affaires : même règle que le tableau de bord (une commande remboursée ne compte pas).
  select jsonb_build_object('amount', coalesce(sum(greatest(o.total_amount - r.refunded, 0)), 0),
                            'orders', count(*) filter (where not r.returned and o.total_amount > 0)) into v_sales
    from public.orders o cross join lateral ezial_private.order_refund_state(o.id) r
   where o.status is distinct from 'cancelled' and not (o.payment_required and o.paid_processed_at is null);
  return jsonb_build_object('enabled', s.transfers_enabled, 'dailyMax', s.daily_max_fcfa,
    'leftToday', greatest(0, s.daily_max_fcfa - ezial_private.owner_used_today()), 'sales', v_sales,
    'accounts', (select jsonb_agg(jsonb_build_object('provider', a.p, 'phone', case a.p when 'wave' then s.wave_phone else s.orange_phone end,
        'balance', ezial_private.owner_account_balance(a.p), 'available', ezial_private.owner_available(a.p),
        'dueShops', d.shops, 'dueSuppliers', d.suppliers, 'dueDrivers', d.drivers, 'dueDeliveries', d.deliveries, 'dueRefunds', d.refunds,
        'checkedAt', (select max(c.created_at) from public.owner_balance_checks c where c.provider = a.p)) order by a.i)
      from (values (1, 'wave'), (2, 'orange_money')) a(i, p) cross join lateral ezial_private.owner_account_due(a.p) d),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'provider', t.provider, 'amount', t.amount, 'status', t.status, 'at', t.created_at,
        'canResolve', t.status = 'unknown' and t.updated_at < now() - interval '15 minutes' and t.created_at < now() - interval '30 minutes') order by t.created_at desc)
      from (select * from public.owner_transfers order by created_at desc limit 50) t), '[]'::jsonb));
end $$;

create or replace function public.admin_owner_set_real_balance(p_provider text, p_amount integer) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_owner();
begin
  if p_provider is null or p_provider not in ('wave', 'orange_money') or p_amount is null or p_amount < 0 or p_amount > 100000000 then
    raise exception 'Montant invalide.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('owner-transfer', 0));
  if exists (select 1 from public.owner_transfers where status in ('requested', 'processing', 'unknown')) then
    raise exception 'Un transfert est en cours. Attendez son résultat.' using errcode = 'P0001'; end if;
  insert into public.owner_balance_checks (provider, real_balance, flow_at_check, created_by)
    values (p_provider, p_amount, ezial_private.owner_account_flow(p_provider), v);
  perform ezial_private.audit('admin', 'owner_real_balance', 'profile', v, jsonb_build_object('provider', p_provider, 'amount', p_amount));
end $$;

create or replace function ezial_private.kick_owner_transfers() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/owner-transfers-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
exception when others then null;
end $$;

-- Un transfert demandé par elle. p_request_id (créé par l'écran) : un double toucher renvoie le même transfert.
create or replace function public.admin_owner_transfer(p_provider text, p_amount integer, p_request_id uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_owner(); s public.owner_wallet_settings; v_status text; v_avail integer; v_left integer;
begin
  if p_request_id is null or p_provider is null or p_provider not in ('wave', 'orange_money') then raise exception 'Demande invalide.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('owner-transfer', 0));
  select status into v_status from public.owner_transfers where idempotency_key = 'owner-transfer:' || p_request_id;
  if found then return v_status; end if;
  select * into s from public.owner_wallet_settings where id;
  if not s.transfers_enabled then raise exception 'Les transferts ne sont pas encore allumés.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Indiquez un montant.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.owner_transfers where status in ('requested', 'processing', 'unknown')) then
    raise exception 'Un transfert est déjà en cours. Attendez son résultat.' using errcode = 'P0001'; end if;
  v_avail := ezial_private.owner_available(p_provider);
  if p_amount > v_avail then raise exception 'Vous pouvez retirer % au maximum sur ce compte.', ezial_private.fcfa(v_avail) using errcode = 'P0001'; end if;
  v_left := greatest(0, s.daily_max_fcfa - ezial_private.owner_used_today());
  if p_amount > v_left then raise exception 'Limite du jour : il reste %.', ezial_private.fcfa(v_left) using errcode = 'P0001'; end if;
  insert into public.owner_transfers (owner_id, provider, recipient_phone, amount, idempotency_key)
    values (v, p_provider, case p_provider when 'wave' then s.wave_phone else s.orange_phone end, p_amount, 'owner-transfer:' || p_request_id);
  perform ezial_private.audit('admin', 'owner_transfer_requested', 'profile', v, jsonb_build_object('provider', p_provider, 'amount', p_amount));
  perform ezial_private.kick_owner_transfers();
  return 'requested';
end $$;

-- Résultat resté incertain : elle a vérifié dans son application si l'argent est arrivé.
create or replace function public.admin_owner_transfer_resolve(p_id uuid, p_received boolean) returns text language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_owner(); t public.owner_transfers;
begin
  select * into t from public.owner_transfers where id = p_id for update;
  if t.id is null or p_received is null or t.status <> 'unknown' or t.updated_at >= now() - interval '15 minutes' or t.created_at >= now() - interval '30 minutes' then
    raise exception 'Ce transfert ne peut pas être réglé maintenant.' using errcode = 'P0001'; end if;
  update public.owner_transfers set status = case when p_received then 'succeeded' else 'failed' end, completed_at = now(), updated_at = now(), resolved_by = v where id = t.id;
  perform ezial_private.audit('admin', 'owner_transfer_resolved', 'owner_transfer', t.id, jsonb_build_object('received', p_received));
  return case when p_received then 'succeeded' else 'failed' end;
end $$;

-- Fonctions du serveur (service_role) -------------------------------------------------------------------------------------
-- Réservation : seulement une demande de moins de 10 minutes ; plus vieille, elle est abandonnée (elle décide du moment).
create or replace function public.owner_transfers_claim(p_provider text) returns setof public.owner_transfers language plpgsql security definer set search_path = '' as $$
begin
  update public.owner_transfers set status = 'failed', completed_at = now(), updated_at = now(), last_error = 'Non envoyé à temps : rien n''est parti.'
   where status = 'requested' and created_at < now() - interval '10 minutes';
  return query update public.owner_transfers t set status = 'processing', sent_at = now(), updated_at = now()
    where t.id = (select x.id from public.owner_transfers x join public.owner_wallet_settings s on s.id and s.transfers_enabled
                   where x.status = 'requested' and x.provider = p_provider limit 1 for update of x skip locked)
    returning t.*;
end $$;

create or replace function public.owner_transfers_to_reconcile(p_provider text) returns setof public.owner_transfers language sql stable security definer set search_path = '' as $$
  select * from public.owner_transfers where provider = p_provider
     and ((status = 'unknown' and sent_at < now() - interval '1 minute') or (status = 'processing' and sent_at < now() - interval '5 minutes'));
$$;

create or replace function public.owner_transfer_record_result(p_id uuid, p_outcome text, p_provider_reference text default null, p_error text default null, p_fee integer default null)
returns text language plpgsql security definer set search_path = '' as $$
declare t public.owner_transfers; v text := p_outcome; v_name text;
begin
  if p_outcome not in ('succeeded', 'failed', 'unknown', 'retry') then raise exception 'Résultat invalide.'; end if;
  select * into t from public.owner_transfers where id = p_id for update;
  if t.id is null then return 'not_found'; end if;
  if t.status in ('succeeded', 'failed') then return t.status; end if;
  -- « retry » = rien n'est parti. Jamais de renvoi : échec, et elle recommence si elle veut. Tant que l'envoi est récent, on attend.
  if v = 'retry' then
    v := case when t.sent_at < now() - interval '10 minutes' or t.status = 'processing' and p_provider_reference is null and p_error not ilike 'Introuvable%' then 'failed' else 'unknown' end;
  end if;
  update public.owner_transfers set status = v, updated_at = case when v = 'unknown' and t.status = 'unknown' then updated_at else now() end,
    completed_at = case when v = 'unknown' then null else now() end, last_error = case when v = 'succeeded' then null else left(p_error, 300) end,
    provider_reference = coalesce(p_provider_reference, provider_reference), provider_fee = coalesce(p_fee, provider_fee) where id = t.id;
  if v in ('succeeded', 'failed') then
    v_name := case t.provider when 'wave' then 'Wave' else 'Orange Money' end;
    perform ezial_private.audit('service', 'owner_transfer_' || v, 'owner_transfer', t.id, jsonb_build_object('amount', t.amount, 'provider', t.provider));
    perform public.notify_user(t.owner_id, 'owner_transfer', case when v = 'succeeded' then 'Transfert reçu' else 'Transfert non effectué' end,
      case when v = 'succeeded' then ezial_private.fcfa(t.amount) || ' envoyés sur votre compte ' || v_name || '.'
           else 'Votre transfert de ' || ezial_private.fcfa(t.amount) || ' vers ' || v_name || ' n''est pas parti. L''argent reste sur le compte.' end,
      '/pro/admin/finances', null, null, null, null);
  end if;
  return v;
end $$;

revoke all on function ezial_private.assert_owner(), ezial_private.owner_account_flow(text), ezial_private.owner_account_balance(text), ezial_private.owner_account_due(text),
  ezial_private.owner_available(text), ezial_private.owner_used_today(), ezial_private.kick_owner_transfers() from public, anon, authenticated;
revoke all on function public.admin_owner_wallet(), public.admin_owner_set_real_balance(text, integer), public.admin_owner_transfer(text, integer, uuid),
  public.admin_owner_transfer_resolve(uuid, boolean) from public, anon;
grant execute on function public.admin_owner_wallet(), public.admin_owner_set_real_balance(text, integer), public.admin_owner_transfer(text, integer, uuid),
  public.admin_owner_transfer_resolve(uuid, boolean) to authenticated;
revoke all on function public.owner_transfers_claim(text), public.owner_transfers_to_reconcile(text), public.owner_transfer_record_result(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.owner_transfers_claim(text), public.owner_transfers_to_reconcile(text), public.owner_transfer_record_result(uuid, text, text, text, integer) to service_role;
commit;

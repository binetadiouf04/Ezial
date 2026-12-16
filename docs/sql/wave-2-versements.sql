-- ============================================================================
-- Wave Payout : versements automatiques (vendeurs, fournisseurs), retraits des livreurs, reversements. 16 déc. 2026.
--
-- TOUT EST ÉTEINT À L'EXÉCUTION : aucun appel à Wave ne peut partir de cette migration.
--   * payment_settings.wave_payouts_enabled        = false  (versements Wave aux vendeurs)
--   * supplier_automation_settings.wave_payouts_enabled (inchangé, déjà éteint) + payout_at_ready = false (fournisseurs dès « prête »)
--   * payment_settings.driver_withdrawals_enabled  = false  (retraits des livreurs)
--   * et la fonction Edge n'envoie rien tant que le secret WAVE_PAYOUT_ENABLED ≠ « true » (seconde serrure).
-- Pas de rétroactivité : chaque interrupteur enregistre sa date d'activation (…_enabled_at) ; seules les parts devenues versables,
-- les versements fournisseurs autorisés et les retraits demandés APRÈS cette date partent automatiquement.
-- Orange Money et les commandes existantes : inchangés (seuls les versements Wave sont filtrés ; la boutique officielle n'est jamais versée).
--
-- Contenu :
--   1. interrupteurs et dates d'activation ;  2. versements vendeurs Wave (filtre, clé de nouvel essai après échec définitif, délai
--   progressif, notification « en cours », texte de succès) ;  3. fournisseurs versés dès que la partie Ezial Boutique est prête et payée
--   (derrière payout_at_ready) ;  4. retraits des livreurs (moyen de réception tracé, solde, réservation atomique, file, résultats) ;
--   5. sommes à récupérer et reversements Wave (jamais automatiques) ;  6. vues et actions d'administration.
-- Fonctions existantes modifiées par remplacement de texte (la migration s'arrête sans rien changer si un repère manque) :
--   payouts_prepare_due, payouts_claim_batch, payouts_record_result, supplier_payout_claim, ezial_private.supplier_payout_blockers.
-- Idempotente. Retour arrière : wave-2-versements-retour.sql. Une seule transaction.
-- ============================================================================
begin;

-- Outil de remplacement (session seulement) : remplace p_old par p_new une fois ; ne fait rien si p_new est déjà présent.
create or replace function pg_temp.wave2_patch(p_sig text, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text;
begin
  v_def := pg_get_functiondef(p_sig::regprocedure);
  if position(p_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, p_old, ''))) <> length(p_old) then
    raise exception 'wave-2-versements : % a changé (repère introuvable ou multiple). Rien n''a été modifié.', p_sig;
  end if;
  execute replace(v_def, p_old, p_new);
end $f$;

-- 1. Interrupteurs -----------------------------------------------------------------------------------------------------
alter table public.payment_settings
  add column if not exists wave_payouts_enabled boolean not null default false,
  add column if not exists wave_payouts_enabled_at timestamptz,
  add column if not exists driver_withdrawals_enabled boolean not null default false,
  add column if not exists driver_withdrawals_enabled_at timestamptz,
  add column if not exists driver_withdrawal_min_fcfa integer,
  add column if not exists driver_withdrawal_max_fcfa integer;
alter table public.payment_settings drop constraint if exists payment_settings_driver_withdrawal_limits_check;
alter table public.payment_settings add constraint payment_settings_driver_withdrawal_limits_check
  check ((driver_withdrawal_min_fcfa is null or driver_withdrawal_min_fcfa > 0) and (driver_withdrawal_max_fcfa is null or driver_withdrawal_max_fcfa > 0)
     and (driver_withdrawal_min_fcfa is null or driver_withdrawal_max_fcfa is null or driver_withdrawal_min_fcfa <= driver_withdrawal_max_fcfa));
alter table public.supplier_automation_settings
  add column if not exists wave_payouts_enabled_at timestamptz,
  add column if not exists payout_at_ready boolean not null default false;

-- Date d'activation : posée à l'allumage, effacée à l'extinction (un nouvel allumage ne rattrape jamais le passé).
create or replace function ezial_private.trg_wave_switch_dates() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'payment_settings' then
    if new.wave_payouts_enabled and not coalesce(old.wave_payouts_enabled, false) then new.wave_payouts_enabled_at := now();
    elsif not new.wave_payouts_enabled then new.wave_payouts_enabled_at := null; end if;
    if new.driver_withdrawals_enabled and not coalesce(old.driver_withdrawals_enabled, false) then new.driver_withdrawals_enabled_at := now();
    elsif not new.driver_withdrawals_enabled then new.driver_withdrawals_enabled_at := null; end if;
  else
    if coalesce(new.wave_payouts_enabled, false) and not coalesce(old.wave_payouts_enabled, false) then new.wave_payouts_enabled_at := now();
    elsif not coalesce(new.wave_payouts_enabled, false) then new.wave_payouts_enabled_at := null; end if;
  end if;
  return new;
end $$;
revoke all on function ezial_private.trg_wave_switch_dates() from public, anon, authenticated;
drop trigger if exists trg_wave_switch_dates on public.payment_settings;
create trigger trg_wave_switch_dates before update on public.payment_settings for each row execute function ezial_private.trg_wave_switch_dates();
drop trigger if exists trg_wave_switch_dates on public.supplier_automation_settings;
create trigger trg_wave_switch_dates before update on public.supplier_automation_settings for each row execute function ezial_private.trg_wave_switch_dates();
-- Déjà allumé (supplier_automation_settings) sans date : la date d'activation devient maintenant (rien d'antérieur ne part).
update public.supplier_automation_settings set wave_payouts_enabled_at = now() where id and wave_payouts_enabled and wave_payouts_enabled_at is null;

-- Montant lisible : 9000 → « 9 000 FCFA ».
create or replace function ezial_private.fcfa(p integer) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(coalesce(p, 0)::text, '(\d)(?=(\d{3})+$)', '\1 ', 'g') || ' FCFA';
$$;

-- Appel immédiat de payouts-dispatch (pg_net, après validation) ; la tâche planifiée reste le filet de sécurité.
create or replace function ezial_private.kick_payouts_dispatch() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/payouts-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
exception when others then null;
end $$;
revoke all on function ezial_private.kick_payouts_dispatch() from public, anon, authenticated;

-- 2. Versements vendeurs par Wave ----------------------------------------------------------------------------------------
-- Une vente n'est versée par Wave que si elle est devenue versable APRÈS l'activation des versements Wave.
create or replace function ezial_private.wave_sale_payable(p_available_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.wave_payouts_enabled and s.wave_payouts_enabled_at is not null and p_available_at is not null
                          and p_available_at >= s.wave_payouts_enabled_at
                     from public.payment_settings s where s.id), false);
$$;
create or replace function ezial_private.shop_is_official(p_shop uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select sh.is_official from public.shops sh where sh.id = p_shop), false);
$$;
-- Nouvel essai après un échec DÉFINITIF chez Wave (aucun transfert) : nouvelle clé « …_e{n} ». Jamais après un état incertain.
create or replace function ezial_private.wave_retry_suffix(p_order_shop uuid, p_provider text) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_provider <> 'wave' then '' else coalesce(nullif((select '_e' || count(*) from public.seller_payouts p
     where p.status = 'failed' and p.provider = 'wave' and p.idempotency_key like 'payout_os_' || p_order_shop || '_wave_%'), '_e0'), '') end;
$$;
revoke all on function ezial_private.wave_sale_payable(timestamptz), ezial_private.shop_is_official(uuid), ezial_private.wave_retry_suffix(uuid, text) from public, anon, authenticated;

select pg_temp.wave2_patch('public.payouts_prepare_due()',
  'select st.id, st.shop_id, st.order_shop_id, st.net_amount, ezial_private.payout_provider_for_sale(st.shop_id, o.id) as target',
  'select st.id, st.shop_id, st.order_shop_id, st.net_amount, st.available_at, ezial_private.payout_provider_for_sale(st.shop_id, o.id) as target');
select pg_temp.wave2_patch('public.payouts_prepare_due()',
  'where d.target is not null',
  'where d.target is not null and (d.target <> ''wave'' or ezial_private.wave_sale_payable(d.available_at)) and not ezial_private.shop_is_official(d.shop_id) -- wave-2-versements');
select pg_temp.wave2_patch('public.payouts_prepare_due()',
  'and ezial_private.payout_provider_for_sale(st.shop_id, o.id) = v.provider;',
  'and ezial_private.payout_provider_for_sale(st.shop_id, o.id) = v.provider and (v.provider <> ''wave'' or ezial_private.wave_sale_payable(st.available_at));');
select pg_temp.wave2_patch('public.payouts_prepare_due()',
  '''payout_os_'' || v.order_shop_id || ''_'' || v.provider || ''_'' || v_key',
  '''payout_os_'' || v.order_shop_id || ''_'' || v.provider || ''_'' || v_key || ezial_private.wave_retry_suffix(v.order_shop_id, v.provider)');
select pg_temp.wave2_patch('public.payouts_claim_batch(integer)',
  'and p.status in (''scheduled'', ''blocked'') and p.next_attempt_at <= now()',
  'and p.status in (''scheduled'', ''blocked'') and p.next_attempt_at <= now() and (p.provider <> ''wave'' or (s.wave_payouts_enabled and s.wave_payouts_enabled_at is not null and p.created_at >= s.wave_payouts_enabled_at))');
select pg_temp.wave2_patch('public.payouts_record_result(uuid,text,text,text)',
  '''Un versement de '' || p.amount || '' FCFA a été envoyé sur votre compte '' || case p.provider when ''wave'' then ''Wave'' else ''Orange Money'' end || ''.''',
  '''Votre versement de '' || ezial_private.fcfa(p.amount) || '' a été effectué avec succès.''');

-- Versement Wave créé : délai progressif après des échecs définitifs (solde insuffisant…) et message « en cours » (une seule fois).
create or replace function ezial_private.trg_wave_seller_payout_created() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_failed integer; v_owner uuid; v_os text;
begin
  if new.provider <> 'wave' then return new; end if;
  v_os := substring(new.idempotency_key from '^payout_os_([0-9a-f-]{36})_');
  select count(*) into v_failed from public.seller_payouts p
   where v_os is not null and p.status = 'failed' and p.provider = 'wave' and p.idempotency_key like 'payout_os_' || v_os || '_wave_%';
  if tg_op = 'INSERT' and tg_when = 'BEFORE' then
    if v_failed > 0 then new.next_attempt_at := now() + least(v_failed, 24) * interval '1 hour'; end if;
    return new;
  end if;
  if v_failed = 0 then
    select owner_id into v_owner from public.shops where id = new.shop_id;
    perform public.notify_user(v_owner, 'payout_processing', 'Versement en cours',
      'Votre commande est prête. Votre versement de ' || ezial_private.fcfa(new.amount) || ' est en cours de traitement.',
      '/pro/seller/finances', null, null, null, new.shop_id);
  end if;
  return null;
end $$;
revoke all on function ezial_private.trg_wave_seller_payout_created() from public, anon, authenticated;
drop trigger if exists trg_wave_seller_payout_backoff on public.seller_payouts;
create trigger trg_wave_seller_payout_backoff before insert on public.seller_payouts for each row execute function ezial_private.trg_wave_seller_payout_created();
drop trigger if exists trg_wave_seller_payout_notify on public.seller_payouts;
create trigger trg_wave_seller_payout_notify after insert on public.seller_payouts for each row execute function ezial_private.trg_wave_seller_payout_created();

-- 3. Fournisseurs : versés comme les vendeurs, dès que la partie Ezial Boutique est prête et payée ----------------------------
create or replace function ezial_private.official_part_ready(p_order uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.payout_at_ready from public.supplier_automation_settings s where s.id), false)
     and exists (select 1 from public.order_shops os join public.shops sh on sh.id = os.shop_id and sh.is_official
                  where os.order_id = p_order and os.status in ('ready', 'ready_for_pickup', 'picked_up', 'out_for_delivery', 'delivered', 'completed'));
$$;
revoke all on function ezial_private.official_part_ready(uuid) from public, anon, authenticated;
select pg_temp.wave2_patch('ezial_private.supplier_payout_blockers(uuid)',
  'if not exists (select 1 from public.supplier_pickup_stops s where s.supplier_request_id = r.id and s.status in (''en_route'', ''picked_up'')) then',
  'if not exists (select 1 from public.supplier_pickup_stops s where s.supplier_request_id = r.id and s.status in (''en_route'', ''picked_up'')) and not ezial_private.official_part_ready(r.order_id) then');
select pg_temp.wave2_patch('public.supplier_payout_claim(text[],integer)',
  '(p.provider = ''wave'' and coalesce(s.wave_payouts_enabled, false))',
  '(p.provider = ''wave'' and coalesce(s.wave_payouts_enabled, false) and s.wave_payouts_enabled_at is not null and coalesce(p.authorized_at, p.created_at) >= s.wave_payouts_enabled_at)');

-- Partie Ezial Boutique « prête » (ou paiement confirmé après coup) : création du versement de chaque fournisseur confirmé.
-- Jamais bloquant pour le vendeur : une erreur ici n'empêche pas de marquer « prête ».
create or replace function ezial_private.trg_supplier_payout_at_ready() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order uuid; r record;
begin
  if tg_table_name = 'orders' then v_order := new.id; else v_order := new.order_id; end if;
  if not ezial_private.official_part_ready(v_order) then return null; end if;
  for r in select sr.id from public.supplier_requests sr where sr.order_id = v_order and sr.status = 'confirmed'
             and not exists (select 1 from public.supplier_payouts p where p.supplier_request_id = sr.id and p.status not in ('failed', 'cancelled')) loop
    begin
      perform ezial_private.create_supplier_payout(r.id);
    exception when others then
      perform ezial_private.audit('system', 'supplier_payout_at_ready_error', 'supplier_request', r.id, jsonb_build_object('error', left(sqlerrm, 200)));
    end;
  end loop;
  return null;
end $$;
revoke all on function ezial_private.trg_supplier_payout_at_ready() from public, anon, authenticated;
drop trigger if exists trg_z_supplier_payout_at_ready on public.order_shops;
create trigger trg_z_supplier_payout_at_ready after update of status on public.order_shops for each row
  when (new.status is distinct from old.status and new.status in ('ready', 'ready_for_pickup')) execute function ezial_private.trg_supplier_payout_at_ready();
drop trigger if exists trg_z_supplier_payout_at_paid on public.orders;
create trigger trg_z_supplier_payout_at_paid after update of payment_status on public.orders for each row
  when (new.payment_status = 'paid' and old.payment_status is distinct from 'paid') execute function ezial_private.trg_supplier_payout_at_ready();

-- 4. Retraits des livreurs ----------------------------------------------------------------------------------------------
-- Numéro de réception : historique complet (jamais supprimé) ; le premier est validé, un changement attend un administrateur.
create table if not exists public.driver_payout_methods (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null default 'wave' check (provider = 'wave'),
  phone text not null check (phone ~ '^\+2217\d{8}$'),
  status text not null default 'pending_review' check (status in ('pending_review', 'approved', 'rejected', 'superseded')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid, reviewed_at timestamptz, review_note text);
create unique index if not exists driver_payout_methods_one_approved on public.driver_payout_methods (driver_id) where status = 'approved';
create unique index if not exists driver_payout_methods_one_pending on public.driver_payout_methods (driver_id) where status = 'pending_review';
alter table public.driver_payout_methods enable row level security;
drop policy if exists driver_payout_methods_own on public.driver_payout_methods;
create policy driver_payout_methods_own on public.driver_payout_methods for select to authenticated using (driver_id = (select auth.uid()));
revoke all on public.driver_payout_methods from anon, authenticated;
grant select on public.driver_payout_methods to authenticated;

create table if not exists public.driver_withdrawals (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.profiles(id),
  payout_method_id uuid not null references public.driver_payout_methods(id),
  provider text not null default 'wave' check (provider = 'wave'),
  recipient_phone text not null,                          -- figé à la demande
  amount integer not null check (amount > 0),             -- figé à la demande
  status text not null default 'requested' check (status in ('requested', 'processing', 'unknown', 'succeeded', 'failed', 'cancelled')),
  idempotency_key text not null unique,                   -- clé Wave persistante (aussi client_reference)
  provider_reference text, provider_fee integer, attempts integer not null default 0,
  manual_reference text, handled_by uuid, handled_note text,   -- règlement manuel par l'administration (paiement hors Ezial ou refus)
  next_attempt_at timestamptz not null default now(), last_error text,
  created_at timestamptz not null default now(), sent_at timestamptz, completed_at timestamptz, updated_at timestamptz not null default now());
create unique index if not exists driver_withdrawals_provider_ref on public.driver_withdrawals (provider, provider_reference) where provider_reference is not null;
-- Un seul retrait non terminé par livreur (verrou en base en plus du verrou de la fonction).
create unique index if not exists driver_withdrawals_one_open on public.driver_withdrawals (driver_id) where status in ('requested', 'processing', 'unknown');
alter table public.driver_withdrawals enable row level security;
drop policy if exists driver_withdrawals_own on public.driver_withdrawals;
create policy driver_withdrawals_own on public.driver_withdrawals for select to authenticated using (driver_id = (select auth.uid()));
revoke all on public.driver_withdrawals from anon, authenticated;
grant select on public.driver_withdrawals to authenticated;

-- Gains : rémunération enregistrée sur les livraisons TERMINÉES (delivery_missions.driver_earning, code client vérifié par le serveur).
create or replace function ezial_private.driver_wallet_numbers(p_driver uuid)
returns table (earned bigint, pending_gains bigint, reserved bigint, withdrawn bigint, available bigint, week bigint, year bigint)
language sql stable security definer set search_path = '' as $$
  with m as (select status, greatest(coalesce(driver_earning, 0), 0) as e, delivered_at from public.delivery_missions where driver_id = p_driver),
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
revoke all on function ezial_private.driver_wallet_numbers(uuid) from public, anon, authenticated;

create or replace function ezial_private.assert_driver() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := (select auth.uid());
begin
  if v is null or not exists (select 1 from public.profiles p where p.id = v and p.role::text = 'driver' and not coalesce(p.is_suspended, false)) then
    raise exception 'Réservé aux livreurs.' using errcode = 'P0001';
  end if;
  return v;
end $$;
revoke all on function ezial_private.assert_driver() from public, anon, authenticated;

create or replace function public.driver_wallet() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_driver(); n record; s public.payment_settings;
begin
  select * into n from ezial_private.driver_wallet_numbers(v);
  select * into s from public.payment_settings where id;
  return jsonb_build_object(
    'available', n.available, 'pendingGains', n.pending_gains, 'reserved', n.reserved, 'withdrawn', n.withdrawn, 'earned', n.earned,
    'week', n.week, 'year', n.year,
    'enabled', coalesce(s.driver_withdrawals_enabled, false), 'min', s.driver_withdrawal_min_fcfa, 'max', s.driver_withdrawal_max_fcfa,
    'method', (select jsonb_build_object('phone', m.phone, 'provider', m.provider) from public.driver_payout_methods m where m.driver_id = v and m.status = 'approved'),
    'pendingMethod', (select jsonb_build_object('phone', m.phone, 'submittedAt', m.submitted_at) from public.driver_payout_methods m where m.driver_id = v and m.status = 'pending_review'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'amount', w.amount, 'status', w.status, 'phone', w.recipient_phone,
                 'createdAt', w.created_at, 'completedAt', w.completed_at) order by w.created_at desc)
               from (select * from public.driver_withdrawals where driver_id = v order by created_at desc limit 50) w), '[]'::jsonb));
end $$;
revoke all on function public.driver_wallet() from public, anon;
grant execute on function public.driver_wallet() to authenticated;

create or replace function public.driver_submit_payout_method(p_phone text) returns text language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_driver(); v_phone text := ezial_private.normalize_wallet_phone(p_phone); v_cur public.driver_payout_methods;
begin
  if v_phone is null then raise exception 'Numéro Wave invalide (exemple : 77 123 45 67).' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('driver-payout-method:' || v, 0));
  select * into v_cur from public.driver_payout_methods where driver_id = v and status = 'approved';
  if v_cur.id is not null and v_cur.phone = v_phone then
    update public.driver_payout_methods set status = 'superseded', reviewed_at = now(), review_note = 'annulé : numéro identique' where driver_id = v and status = 'pending_review';
    return 'approved';
  end if;
  update public.driver_payout_methods set status = 'superseded', reviewed_at = now(), review_note = 'remplacé par une nouvelle demande' where driver_id = v and status = 'pending_review';
  if v_cur.id is null then
    insert into public.driver_payout_methods (driver_id, phone, status, reviewed_at, review_note) values (v, v_phone, 'approved', now(), 'premier numéro');
    perform ezial_private.audit('driver', 'driver_payout_method_set', 'profile', v, '{}'::jsonb);
    return 'approved';
  end if;
  insert into public.driver_payout_methods (driver_id, phone) values (v, v_phone);
  perform ezial_private.audit('driver', 'driver_payout_method_change_requested', 'profile', v, '{}'::jsonb);
  perform public.notify_admins('driver_payout_method', 'Un livreur demande à changer son numéro de retrait Wave.', '/pro/admin/paiements', null, null, null, null);
  return 'pending_review';
end $$;
revoke all on function public.driver_submit_payout_method(text) from public, anon;
grant execute on function public.driver_submit_payout_method(text) to authenticated;

create or replace function public.admin_review_driver_payout_method(p_id uuid, p_approve boolean, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.driver_payout_methods;
begin
  perform ezial_private.assert_admin();
  select * into m from public.driver_payout_methods where id = p_id for update;
  if m.id is null or m.status <> 'pending_review' then raise exception 'Demande introuvable ou déjà traitée.' using errcode = 'P0001'; end if;
  if p_approve then
    update public.driver_payout_methods set status = 'superseded', reviewed_at = now(), reviewed_by = (select auth.uid()), review_note = 'remplacé' where driver_id = m.driver_id and status = 'approved';
  end if;
  update public.driver_payout_methods set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now(),
    reviewed_by = (select auth.uid()), review_note = left(p_note, 300) where id = m.id;
  perform ezial_private.audit('admin', case when p_approve then 'driver_payout_method_approved' else 'driver_payout_method_rejected' end, 'driver_payout_method', m.id, '{}'::jsonb);
  return case when p_approve then 'approved' else 'rejected' end;
end $$;
revoke all on function public.admin_review_driver_payout_method(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_driver_payout_method(uuid, boolean, text) to authenticated;

-- Demande de retrait : identité, solde réel, verrou, un seul retrait ouvert, bornes configurables, montant et numéro figés.
-- p_request_id : identifiant généré par l'écran ; un double clic renvoie la même demande au lieu d'en créer une seconde.
create or replace function public.driver_request_withdrawal(p_amount integer, p_all boolean default false, p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_driver(); s public.payment_settings; n record; m public.driver_payout_methods;
  v_amount integer; v_key text; w public.driver_withdrawals;
begin
  v_key := 'driver-withdrawal:' || coalesce(p_request_id, gen_random_uuid());
  perform pg_advisory_xact_lock(hashtextextended('driver-withdrawal:' || v, 0));
  select * into w from public.driver_withdrawals where idempotency_key = v_key;
  if w.id is not null then
    if w.driver_id <> v then raise exception 'Demande invalide.' using errcode = 'P0001'; end if;
    return jsonb_build_object('id', w.id, 'amount', w.amount, 'status', w.status, 'duplicate', true);
  end if;
  select * into s from public.payment_settings where id;
  -- Interrupteur éteint : la demande est quand même enregistrée (montant réservé) et réglée à la main par l'administration ;
  -- allumé : elle part automatiquement par Wave.
  if exists (select 1 from public.driver_withdrawals where driver_id = v and status in ('requested', 'processing', 'unknown')) then
    raise exception 'Un retrait est déjà en cours. Attendez son résultat.' using errcode = 'P0001';
  end if;
  select * into m from public.driver_payout_methods where driver_id = v and status = 'approved';
  if m.id is null then raise exception 'Ajoutez d''abord votre numéro Wave.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.driver_payout_methods where driver_id = v and status = 'pending_review') then
    raise exception 'Votre nouveau numéro est en cours de vérification par Ezial.' using errcode = 'P0001';
  end if;
  select * into n from ezial_private.driver_wallet_numbers(v);
  v_amount := case when coalesce(p_all, false) then n.available::integer else p_amount end;
  if v_amount is null or v_amount <= 0 then raise exception 'Aucun montant disponible à retirer.' using errcode = 'P0001'; end if;
  if v_amount > n.available then raise exception 'Montant supérieur à votre solde disponible (%).', ezial_private.fcfa(n.available::integer) using errcode = 'P0001'; end if;
  if s.driver_withdrawal_min_fcfa is not null and v_amount < s.driver_withdrawal_min_fcfa then
    raise exception 'Montant minimum : %.', ezial_private.fcfa(s.driver_withdrawal_min_fcfa) using errcode = 'P0001'; end if;
  if s.driver_withdrawal_max_fcfa is not null and v_amount > s.driver_withdrawal_max_fcfa then
    raise exception 'Montant maximum : %.', ezial_private.fcfa(s.driver_withdrawal_max_fcfa) using errcode = 'P0001'; end if;
  insert into public.driver_withdrawals (driver_id, payout_method_id, recipient_phone, amount, idempotency_key)
  values (v, m.id, m.phone, v_amount, v_key) returning * into w;
  perform ezial_private.audit('driver', 'driver_withdrawal_requested', 'driver_withdrawal', w.id, jsonb_build_object('amount', v_amount));
  perform public.notify_user(v, 'driver_withdrawal', 'Retrait enregistré',
    'Votre demande de retrait de ' || ezial_private.fcfa(v_amount) || ' a bien été enregistrée.', '/pro/driver/gains', null, null, null, null);
  if coalesce(s.driver_withdrawals_enabled, false) then perform ezial_private.kick_payouts_dispatch();
  else perform public.notify_admins('driver_withdrawal', 'Demande de retrait livreur de ' || ezial_private.fcfa(v_amount) || ' à régler.', '/pro/admin/paiements', null, null, null, null);
  end if;
  return jsonb_build_object('id', w.id, 'amount', w.amount, 'status', w.status, 'duplicate', false);
end $$;
revoke all on function public.driver_request_withdrawal(integer, boolean, uuid) from public, anon;
grant execute on function public.driver_request_withdrawal(integer, boolean, uuid) to authenticated;

-- Réservé à payouts-dispatch (service_role).
create or replace function public.driver_withdrawals_claim(p_limit integer default 10) returns setof public.driver_withdrawals
language sql security definer set search_path = '' as $$
  with due as (
    select w.id from public.driver_withdrawals w, public.payment_settings s
     where s.id and s.driver_withdrawals_enabled
       and w.status = 'requested' and w.next_attempt_at <= now()
       and exists (select 1 from public.driver_payout_methods m where m.id = w.payout_method_id and m.status = 'approved')
       and not exists (select 1 from public.driver_payout_methods p where p.driver_id = w.driver_id and p.status = 'pending_review')
     order by w.created_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update of w skip locked)
  update public.driver_withdrawals w set status = 'processing', attempts = w.attempts + 1, sent_at = coalesce(w.sent_at, now()), updated_at = now()
    from due where w.id = due.id returning w.*;
$$;
create or replace function public.driver_withdrawals_to_reconcile(p_limit integer default 20) returns setof public.driver_withdrawals
language sql stable security definer set search_path = '' as $$
  select * from public.driver_withdrawals where status = 'unknown' or (status = 'processing' and updated_at < now() - interval '10 minutes')
   order by updated_at limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
create or replace function public.driver_withdrawal_record_result(p_id uuid, p_outcome text, p_provider_reference text default null, p_error text default null, p_fee integer default null)
returns text language plpgsql security definer set search_path = '' as $$
declare w public.driver_withdrawals;
begin
  if p_outcome not in ('succeeded', 'failed', 'unknown', 'retry') then raise exception 'Résultat invalide.'; end if;
  select * into w from public.driver_withdrawals where id = p_id for update;
  if w.id is null then return 'not_found'; end if;
  if w.status in ('succeeded', 'failed', 'cancelled') then return w.status; end if;   -- résultat définitif déjà enregistré
  if p_outcome = 'succeeded' then
    update public.driver_withdrawals set status = 'succeeded', completed_at = now(), updated_at = now(), last_error = null,
      provider_reference = coalesce(p_provider_reference, provider_reference), provider_fee = coalesce(p_fee, provider_fee) where id = w.id;
    perform ezial_private.audit('service', 'driver_withdrawal_succeeded', 'driver_withdrawal', w.id, jsonb_build_object('amount', w.amount));
    perform public.notify_user(w.driver_id, 'driver_withdrawal', 'Retrait effectué',
      'Votre retrait de ' || ezial_private.fcfa(w.amount) || ' a été effectué avec succès.', '/pro/driver/gains', null, null, null, null);
  elsif p_outcome = 'failed' then
    -- Échec définitif confirmé : rien n'a été transféré, le montant redevient disponible.
    update public.driver_withdrawals set status = 'failed', completed_at = now(), updated_at = now(), last_error = left(p_error, 500),
      provider_reference = coalesce(p_provider_reference, provider_reference) where id = w.id;
    perform ezial_private.audit('service', 'driver_withdrawal_failed', 'driver_withdrawal', w.id, jsonb_build_object('error', left(p_error, 300)));
    perform public.notify_user(w.driver_id, 'driver_withdrawal', 'Retrait non effectué',
      'Votre retrait de ' || ezial_private.fcfa(w.amount) || ' n''a pas pu être effectué. Le montant reste disponible.', '/pro/driver/gains', null, null, null, null);
    perform public.notify_admins('payout_failed', 'Retrait livreur échoué : ' || coalesce(left(p_error, 120), 'erreur inconnue'), '/pro/admin/paiements', null, null, null, null);
  elsif p_outcome = 'unknown' then
    update public.driver_withdrawals set status = 'unknown', updated_at = now(), last_error = left(p_error, 500),
      provider_reference = coalesce(p_provider_reference, provider_reference), provider_fee = coalesce(p_fee, provider_fee) where id = w.id;
  else
    -- Rien n'a été créé chez Wave (vérifié) : nouvel envoi avec la MÊME clé et le MÊME montant.
    update public.driver_withdrawals set status = 'requested', updated_at = now(), last_error = left(p_error, 500),
      next_attempt_at = case when w.status = 'unknown' then now() else now() + interval '15 minutes' end where id = w.id;
  end if;
  return (select status from public.driver_withdrawals where id = w.id);
end $$;
-- Réglement manuel (versement Wave automatique éteint, ou décision de l'administration) : seulement une demande pas encore envoyée.
-- « paid » : payée hors Ezial (référence obligatoire) ; « refused » : refusée, montant libéré. Le livreur est prévenu.
create or replace function public.admin_settle_driver_withdrawal(p_id uuid, p_action text, p_reference text default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare w public.driver_withdrawals;
begin
  perform ezial_private.assert_admin();
  if p_action not in ('paid', 'refused') then raise exception 'Action invalide.' using errcode = 'P0001'; end if;
  select * into w from public.driver_withdrawals where id = p_id for update;
  if w.id is null then raise exception 'Demande introuvable.' using errcode = 'P0001'; end if;
  if w.status <> 'requested' or w.attempts > 0 then
    raise exception 'Demande déjà envoyée à Wave ou déjà traitée : aucun règlement manuel possible.' using errcode = 'P0001';
  end if;
  if p_action = 'paid' then
    if coalesce(btrim(p_reference), '') = '' then raise exception 'Référence du paiement obligatoire.' using errcode = 'P0001'; end if;
    update public.driver_withdrawals set status = 'succeeded', completed_at = now(), updated_at = now(), manual_reference = left(btrim(p_reference), 120),
      handled_by = (select auth.uid()), handled_note = left(p_note, 300) where id = w.id;
    perform public.notify_user(w.driver_id, 'driver_withdrawal', 'Retrait effectué',
      'Votre retrait de ' || ezial_private.fcfa(w.amount) || ' a été effectué avec succès.', '/pro/driver/gains', null, null, null, null);
  else
    update public.driver_withdrawals set status = 'cancelled', completed_at = now(), updated_at = now(),
      handled_by = (select auth.uid()), handled_note = left(p_note, 300) where id = w.id;
    perform public.notify_user(w.driver_id, 'driver_withdrawal', 'Retrait refusé',
      'Votre demande de retrait de ' || ezial_private.fcfa(w.amount) || ' a été refusée' || coalesce(' : ' || nullif(btrim(left(p_note, 200)), ''), '')
      || '. Le montant reste disponible.', '/pro/driver/gains', null, null, null, null);
  end if;
  perform ezial_private.audit('admin', 'driver_withdrawal_' || p_action, 'driver_withdrawal', w.id, jsonb_build_object('amount', w.amount));
  return case when p_action = 'paid' then 'succeeded' else 'cancelled' end;
end $$;
revoke all on function public.admin_settle_driver_withdrawal(uuid, text, text, text) from public, anon;
grant execute on function public.admin_settle_driver_withdrawal(uuid, text, text, text) to authenticated;

revoke all on function public.driver_withdrawals_claim(integer), public.driver_withdrawals_to_reconcile(integer),
  public.driver_withdrawal_record_result(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.driver_withdrawals_claim(integer), public.driver_withdrawals_to_reconcile(integer),
  public.driver_withdrawal_record_result(uuid, text, text, text, integer) to service_role;

-- 5. Sommes à récupérer et reversements (jamais de compensation automatique sur d'autres ventes) -------------------------
create table if not exists public.payout_recoveries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('seller', 'supplier', 'driver')),
  seller_payout_id uuid references public.seller_payouts(id),
  supplier_payout_id uuid references public.supplier_payouts(id),
  driver_withdrawal_id uuid references public.driver_withdrawals(id),
  shop_id uuid, order_id uuid,
  amount integer not null check (amount > 0),
  reason text not null,
  status text not null default 'open' check (status in ('open', 'reversal_requested', 'reversal_sending', 'reversed', 'reversal_failed', 'recovered', 'written_off')),
  provider_reference text, last_error text, note text,
  created_by uuid, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), resolved_at timestamptz,
  check (num_nonnulls(seller_payout_id, supplier_payout_id, driver_withdrawal_id) = 1));
create unique index if not exists payout_recoveries_one_active on public.payout_recoveries
  (coalesce(seller_payout_id, supplier_payout_id, driver_withdrawal_id)) where status not in ('recovered', 'written_off', 'reversed');
alter table public.payout_recoveries enable row level security;
revoke all on public.payout_recoveries from anon, authenticated;

-- Commande annulée après versement d'un vendeur : la somme versée devient « à récupérer » (traitement par un administrateur).
create or replace function ezial_private.trg_recovery_from_anomaly() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if new.event_type <> 'finance.anomaly' or new.dedupe_key not like '%:cancelled_after_payout' then return null; end if;
  for r in select distinct p.id, p.amount, p.shop_id, p.provider_reference, os.order_id
             from public.seller_transactions st join public.seller_payouts p on p.id = st.payout_id join public.order_shops os on os.id = st.order_shop_id
            where st.order_shop_id = new.entity_id and p.status in ('succeeded', 'processing', 'unknown') loop
    insert into public.payout_recoveries (kind, seller_payout_id, shop_id, order_id, amount, reason, provider_reference)
    values ('seller', r.id, r.shop_id, r.order_id, r.amount, 'Commande annulée après versement au vendeur.', r.provider_reference)
    on conflict do nothing;
    perform public.notify_admins('payout_recovery', 'Commande annulée après versement : somme à récupérer auprès du vendeur.', '/pro/admin/paiements', r.order_id, null, null, r.shop_id);
  end loop;
  return null;
end $$;
revoke all on function ezial_private.trg_recovery_from_anomaly() from public, anon, authenticated;
drop trigger if exists trg_recovery_from_anomaly on public.ezial_events;
create trigger trg_recovery_from_anomaly after insert on public.ezial_events for each row execute function ezial_private.trg_recovery_from_anomaly();

create or replace function public.admin_open_payout_recovery(p_kind text, p_source_id uuid, p_amount integer, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_ref text; v_max integer; v_shop uuid; v_order uuid;
begin
  perform ezial_private.assert_admin();
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Motif obligatoire.' using errcode = 'P0001'; end if;
  if p_kind = 'seller' then select provider_reference, amount, shop_id into v_ref, v_max, v_shop from public.seller_payouts where id = p_source_id and status = 'succeeded';
  elsif p_kind = 'supplier' then select provider_reference, amount, order_id into v_ref, v_max, v_order from public.supplier_payouts where id = p_source_id and status = 'paid';
  elsif p_kind = 'driver' then select provider_reference, amount into v_ref, v_max from public.driver_withdrawals where id = p_source_id and status = 'succeeded';
  else raise exception 'Type invalide.' using errcode = 'P0001'; end if;
  if v_max is null then raise exception 'Versement introuvable ou non effectué.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > v_max then raise exception 'Montant invalide (au plus %).', ezial_private.fcfa(v_max) using errcode = 'P0001'; end if;
  insert into public.payout_recoveries (kind, seller_payout_id, supplier_payout_id, driver_withdrawal_id, shop_id, order_id, amount, reason, provider_reference, created_by)
  values (p_kind, case when p_kind = 'seller' then p_source_id end, case when p_kind = 'supplier' then p_source_id end,
          case when p_kind = 'driver' then p_source_id end, v_shop, v_order, p_amount, left(p_reason, 300), v_ref, (select auth.uid()))
  returning id into v_id;
  perform ezial_private.audit('admin', 'payout_recovery_opened', 'payout_recovery', v_id, jsonb_build_object('amount', p_amount));
  return v_id;
end $$;

-- Reversement Wave : uniquement sur demande d'un administrateur, versement Wave TOTAL, dans les 3 jours (documentation Wave).
create or replace function public.admin_request_payout_reversal(p_recovery uuid) returns text language plpgsql security definer set search_path = '' as $$
declare r public.payout_recoveries; v_sent timestamptz; v_amount integer; v_provider text;
begin
  perform ezial_private.assert_admin();
  select * into r from public.payout_recoveries where id = p_recovery for update;
  if r.id is null or r.status not in ('open', 'reversal_failed') then raise exception 'Somme introuvable ou déjà traitée.' using errcode = 'P0001'; end if;
  if r.kind = 'seller' then select completed_at, amount, provider into v_sent, v_amount, v_provider from public.seller_payouts where id = r.seller_payout_id;
  elsif r.kind = 'supplier' then select paid_at, amount, provider into v_sent, v_amount, v_provider from public.supplier_payouts where id = r.supplier_payout_id;
  else select completed_at, amount, provider into v_sent, v_amount, v_provider from public.driver_withdrawals where id = r.driver_withdrawal_id; end if;
  if v_provider is distinct from 'wave' or r.provider_reference is null then raise exception 'Reversement possible seulement pour un versement Wave identifié.' using errcode = 'P0001'; end if;
  if r.amount <> v_amount then raise exception 'Wave reverse le versement entier : montant à récupérer différent, traitez-le à la main.' using errcode = 'P0001'; end if;
  if v_sent is null or v_sent < now() - interval '3 days' then raise exception 'Délai de reversement Wave (3 jours) dépassé.' using errcode = 'P0001'; end if;
  update public.payout_recoveries set status = 'reversal_requested', updated_at = now(), last_error = null where id = r.id;
  perform ezial_private.audit('admin', 'payout_reversal_requested', 'payout_recovery', r.id, '{}'::jsonb);
  perform ezial_private.kick_payouts_dispatch();
  return 'reversal_requested';
end $$;

create or replace function public.admin_update_payout_recovery(p_recovery uuid, p_status text, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  if p_status not in ('open', 'recovered', 'written_off') then raise exception 'Statut invalide.' using errcode = 'P0001'; end if;
  update public.payout_recoveries set status = p_status, note = coalesce(left(p_note, 500), note), updated_at = now(),
    resolved_at = case when p_status = 'open' then null else now() end
   where id = p_recovery and status in ('open', 'reversal_failed', 'recovered', 'written_off');
  if not found then raise exception 'Somme introuvable ou reversement en cours.' using errcode = 'P0001'; end if;
  perform ezial_private.audit('admin', 'payout_recovery_' || p_status, 'payout_recovery', p_recovery, '{}'::jsonb);
  return p_status;
end $$;
revoke all on function public.admin_open_payout_recovery(text, uuid, integer, text), public.admin_request_payout_reversal(uuid),
  public.admin_update_payout_recovery(uuid, text, text) from public, anon;
grant execute on function public.admin_open_payout_recovery(text, uuid, integer, text), public.admin_request_payout_reversal(uuid),
  public.admin_update_payout_recovery(uuid, text, text) to authenticated;

create or replace function public.payout_recoveries_to_reverse(p_limit integer default 5) returns table (id uuid, provider_reference text)
language sql security definer set search_path = '' as $$
  with due as (select r.id from public.payout_recoveries r where r.status = 'reversal_requested' and r.provider_reference is not null
                order by r.updated_at limit greatest(1, least(coalesce(p_limit, 5), 20)) for update skip locked)
  update public.payout_recoveries r set status = 'reversal_sending', updated_at = now() from due where r.id = due.id
  returning r.id, r.provider_reference;
$$;
create or replace function public.payout_recovery_record_reversal(p_id uuid, p_outcome text, p_error text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.payout_recoveries;
begin
  select * into r from public.payout_recoveries where id = p_id for update;
  if r.id is null or r.status <> 'reversal_sending' then return coalesce(r.status, 'not_found'); end if;
  if p_outcome = 'reversed' then
    update public.payout_recoveries set status = 'reversed', resolved_at = now(), updated_at = now(), last_error = null where id = r.id;
    perform ezial_private.audit('service', 'payout_reversed', 'payout_recovery', r.id, jsonb_build_object('amount', r.amount));
  elsif p_outcome = 'failed' then
    update public.payout_recoveries set status = 'reversal_failed', updated_at = now(), last_error = left(p_error, 300) where id = r.id;
    perform public.notify_admins('payout_recovery', 'Reversement Wave refusé : ' || coalesce(left(p_error, 120), 'erreur'), '/pro/admin/paiements', r.order_id, null, null, r.shop_id);
  else
    -- Incertain : l'appel est idempotent chez Wave, il sera simplement redemandé.
    update public.payout_recoveries set status = 'reversal_requested', updated_at = now(), last_error = left(p_error, 300) where id = r.id;
  end if;
  return (select status from public.payout_recoveries where id = r.id);
end $$;
revoke all on function public.payout_recoveries_to_reverse(integer), public.payout_recovery_record_reversal(uuid, text, text) from public, anon, authenticated;
grant execute on function public.payout_recoveries_to_reverse(integer), public.payout_recovery_record_reversal(uuid, text, text) to service_role;

-- 6. Administration ----------------------------------------------------------------------------------------------------
create or replace function public.admin_wave_finance(p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from timestamptz := coalesce(p_from, now() - interval '30 days'); v_to timestamptz := coalesce(p_to, now());
begin
  perform ezial_private.assert_admin();
  return jsonb_build_object(
    'switches', (select jsonb_build_object('collections', s.collections_enabled, 'sellerPayouts', s.wave_payouts_enabled, 'sellerPayoutsSince', s.wave_payouts_enabled_at,
        'driverWithdrawals', s.driver_withdrawals_enabled, 'driverWithdrawalsSince', s.driver_withdrawals_enabled_at,
        'driverMin', s.driver_withdrawal_min_fcfa, 'driverMax', s.driver_withdrawal_max_fcfa, 'feesPaidBy', s.fees_paid_by) from public.payment_settings s where s.id),
    'supplierSwitches', (select jsonb_build_object('auto', a.auto_payments_enabled, 'wave', a.wave_payouts_enabled, 'waveSince', a.wave_payouts_enabled_at, 'atReady', a.payout_at_ready)
        from public.supplier_automation_settings a where a.id),
    'api', (select jsonb_build_object('ready', ps.ready, 'balance', ps.last_balance, 'checkedAt', ps.last_checked_at, 'error', ps.last_error)
        from public.payment_provider_status ps where ps.provider = 'wave' and ps.capability = 'disbursement'),
    'collections', (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(amount), 0), 'fees', coalesce(sum(provider_fee), 0))
        from public.payment_transactions where provider = 'wave' and status = 'confirmed' and confirmed_at between v_from and v_to),
    'commissions', (select coalesce(sum(os.commission_amount), 0)::bigint from public.order_shops os join public.orders o on o.id = os.order_id
        where o.payment_status = 'paid' and o.payment_method = 'wave' and o.created_at between v_from and v_to),
    'sellers', (select coalesce(jsonb_object_agg(status, jsonb_build_object('count', c, 'amount', a)), '{}'::jsonb) from
        (select status, count(*) c, coalesce(sum(amount), 0) a from public.seller_payouts where provider = 'wave' and created_at between v_from and v_to group by status) x),
    'suppliers', (select coalesce(jsonb_object_agg(status, jsonb_build_object('count', c, 'amount', a)), '{}'::jsonb) from
        (select status, count(*) c, coalesce(sum(amount), 0) a from public.supplier_payouts where provider = 'wave' and created_at between v_from and v_to group by status) x),
    'drivers', (select coalesce(jsonb_object_agg(status, jsonb_build_object('count', c, 'amount', a, 'fees', f)), '{}'::jsonb) from
        (select status, count(*) c, coalesce(sum(amount), 0) a, coalesce(sum(provider_fee), 0) f from public.driver_withdrawals where created_at between v_from and v_to group by status) x),
    'recoveries', (select jsonb_build_object('open', count(*) filter (where status not in ('recovered', 'written_off', 'reversed')),
        'amount', coalesce(sum(amount) filter (where status not in ('recovered', 'written_off', 'reversed')), 0)) from public.payout_recoveries),
    'pendingDriverMethods', (select count(*) from public.driver_payout_methods where status = 'pending_review'));
end $$;

create or replace function public.admin_wave_operations(p_kind text default null, p_status text default null, p_search text default null,
  p_from timestamptz default null, p_to timestamptz default null, p_limit integer default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(btrim(lower(p_search)), '');
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x."createdAt" desc) from (
    select * from (
      select 'seller' as kind, p.id, p.status, p.amount, null::integer as fee, p.idempotency_key as reference, p.provider_reference as "waveId",
             sh.name as beneficiary, p.last_error as error, p.block_reason as "blockReason", p.attempts, p.created_at as "createdAt", p.completed_at as "completedAt"
        from public.seller_payouts p left join public.shops sh on sh.id = p.shop_id where p.provider = 'wave'
      union all
      select 'supplier', p.id, p.status, p.amount, null, p.reference, p.provider_reference, su.name, p.failure_reason, null, p.attempts, p.created_at, p.paid_at
        from public.supplier_payouts p left join public.suppliers su on su.id = p.supplier_id where p.provider = 'wave'
      union all
      select 'driver', w.id, w.status, w.amount, w.provider_fee, coalesce('Manuel : ' || w.manual_reference, w.idempotency_key), w.provider_reference,
             btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), w.last_error, null, w.attempts, w.created_at, w.completed_at
        from public.driver_withdrawals w left join public.profiles pr on pr.id = w.driver_id
      union all
      select 'recovery', r.id, r.status, r.amount, null, r.reason, r.provider_reference, sh.name, r.last_error, null, 0, r.created_at, r.resolved_at
        from public.payout_recoveries r left join public.shops sh on sh.id = r.shop_id) u
    where (p_kind is null or u.kind = p_kind) and (p_status is null or u.status = p_status)
      and u."createdAt" >= coalesce(p_from, '-infinity') and u."createdAt" <= coalesce(p_to, 'infinity')
      and (v_q is null or lower(coalesce(u.reference, '')) like '%' || v_q || '%' or lower(coalesce(u."waveId", '')) like '%' || v_q || '%'
           or lower(coalesce(u.beneficiary, '')) like '%' || v_q || '%' or u.id::text = v_q)
    order by u."createdAt" desc limit greatest(1, least(coalesce(p_limit, 100), 500))) x), '[]'::jsonb);
end $$;

-- « Vérifier auprès de Wave » : relance immédiate du rapprochement (lecture seule chez Wave).
-- « Relancer » : seulement sans risque — versement bloqué avant envoi, ou retrait en attente ; jamais un état incertain ou réussi.
create or replace function public.admin_wave_payout_action(p_kind text, p_id uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_rows integer := 0;
begin
  perform ezial_private.assert_admin();
  if p_action = 'recheck' then
    if p_kind = 'seller' then update public.seller_payouts set updated_at = now() - interval '11 minutes' where id = p_id and status in ('unknown', 'processing');
    elsif p_kind = 'driver' then update public.driver_withdrawals set updated_at = now() - interval '11 minutes' where id = p_id and status in ('unknown', 'processing');
    elsif p_kind = 'supplier' then update public.supplier_payouts set locked_until = now() where id = p_id and status in ('processing', 'uncertain'); end if;
    get diagnostics v_rows = row_count;
  elsif p_action = 'relaunch' then
    if p_kind = 'seller' then update public.seller_payouts set next_attempt_at = now(), updated_at = now() where id = p_id and status in ('blocked', 'scheduled');
    elsif p_kind = 'driver' then update public.driver_withdrawals set next_attempt_at = now(), updated_at = now() where id = p_id and status = 'requested'; end if;
    get diagnostics v_rows = row_count;
  else raise exception 'Action invalide.' using errcode = 'P0001'; end if;
  if v_rows = 0 then raise exception 'Action impossible dans l''état actuel (aucun risque pris).' using errcode = 'P0001'; end if;
  perform ezial_private.audit('admin', 'wave_payout_' || p_action, p_kind || '_payout', p_id, '{}'::jsonb);
  perform ezial_private.kick_payouts_dispatch();
  return p_action;
end $$;

create or replace function public.admin_set_wave_payout_switches(p_seller boolean, p_drivers boolean, p_min integer default null, p_max integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.payment_settings set wave_payouts_enabled = coalesce(p_seller, wave_payouts_enabled), driver_withdrawals_enabled = coalesce(p_drivers, driver_withdrawals_enabled),
    driver_withdrawal_min_fcfa = p_min, driver_withdrawal_max_fcfa = p_max, updated_at = now() where id;
  perform ezial_private.audit('admin', 'wave_payout_switches', 'payment_settings', null, jsonb_build_object('seller', p_seller, 'drivers', p_drivers, 'min', p_min, 'max', p_max));
  return (select jsonb_build_object('seller', wave_payouts_enabled, 'drivers', driver_withdrawals_enabled) from public.payment_settings where id);
end $$;

create or replace function public.admin_driver_payout_methods() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'phone', m.phone, 'status', m.status, 'submittedAt', m.submitted_at,
      'driver', btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
      'current', (select c.phone from public.driver_payout_methods c where c.driver_id = m.driver_id and c.status = 'approved')) order by m.submitted_at)
    from public.driver_payout_methods m join public.profiles p on p.id = m.driver_id where m.status = 'pending_review'), '[]'::jsonb);
end $$;
revoke all on function public.admin_wave_finance(timestamptz, timestamptz), public.admin_wave_operations(text, text, text, timestamptz, timestamptz, integer),
  public.admin_wave_payout_action(text, uuid, text), public.admin_set_wave_payout_switches(boolean, boolean, integer, integer),
  public.admin_driver_payout_methods() from public, anon;
grant execute on function public.admin_wave_finance(timestamptz, timestamptz), public.admin_wave_operations(text, text, text, timestamptz, timestamptz, integer),
  public.admin_wave_payout_action(text, uuid, text), public.admin_set_wave_payout_switches(boolean, boolean, integer, integer),
  public.admin_driver_payout_methods() to authenticated;

commit;

-- Contrôles (chaque ligne « ok » à true) :
select 'interrupteurs Wave éteints' as controle, (select not wave_payouts_enabled and not driver_withdrawals_enabled from public.payment_settings where id) as ok
union all select 'fournisseurs dès « prête » éteint', (select not payout_at_ready from public.supplier_automation_settings where id)
union all select 'versements Wave filtrés (vendeurs)', position('wave_payouts_enabled_at' in pg_get_functiondef('public.payouts_claim_batch(integer)'::regprocedure)) > 0
union all select 'versements Wave filtrés (fournisseurs)', position('wave_payouts_enabled_at' in pg_get_functiondef('public.supplier_payout_claim(text[],integer)'::regprocedure)) > 0
union all select 'retraits livreurs : RLS', (select bool_and(relrowsecurity) from pg_class where oid in ('public.driver_withdrawals'::regclass, 'public.driver_payout_methods'::regclass, 'public.payout_recoveries'::regclass));
-- Planification : la tâche « payouts-dispatch » existante (toutes les 15 min) traite aussi les retraits livreurs et les reversements ;
-- aucune nouvelle tâche n'est nécessaire.

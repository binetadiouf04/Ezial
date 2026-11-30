-- ============================================================================
-- Remboursements clients : UNE file pour les réclamations approuvées et les annulations par la boutique.
--
-- Règle : le remboursement se fait toujours par le MOYEN DE PAIEMENT INITIAL de la commande (Orange Money ou Wave), vers le numéro
-- de la commande (modifiable par l'administration tant que rien n'est parti). Création à l'approbation d'une réclamation
-- (order_claims.status = 'approuvee') ou à l'annulation d'une part payée (order_shop_cancellations.refund_status = 'to_refund').
-- Le versement ne part AUTOMATIQUEMENT que si : interrupteur général ON + interrupteur du moyen ON + montant <= plafond automatique
-- + numéro valide + paiement initial confirmé + montant <= reste remboursable de la commande. Sinon : file « à autoriser / à faire à la main ».
-- Sûreté identique aux versements fournisseurs : un seul remboursement vivant par origine, clé d'idempotence, verrou, « incertain »
-- jamais renvoyé à l'aveugle, « remboursé » seulement après confirmation du fournisseur de paiement ou saisie manuelle avec référence.
-- Aucune fonction existante n'est modifiée (déclencheurs ajoutés). Wave : envoi automatique indisponible (pas d'API), reste manuel.
-- Prérequis : fournisseurs-3-demandes.sql (alertes Admin). Retour arrière : remboursements-clients-retour.sql.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.admin_alerts') is null or to_regclass('public.order_claims') is null or to_regclass('public.order_shop_cancellations') is null then
    raise exception 'Prérequis absents (fournisseurs-3-demandes.sql, réclamations, annulations) : rien n''a été modifié.';
  end if;
end $$;

create table if not exists public.refund_settings (
  id boolean primary key default true check (id),
  auto_enabled boolean not null default false,
  orange_enabled boolean not null default false,
  wave_enabled boolean not null default false,
  max_auto_fcfa integer not null default 25000 check (max_auto_fcfa between 0 and 500000),
  updated_at timestamptz not null default now()
);
insert into public.refund_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.customer_refunds (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  source text not null check (source in ('claim', 'shop_cancellation', 'manual')),
  source_id uuid,
  order_id uuid not null references public.orders(id) on delete restrict,
  customer_id uuid,
  amount integer not null check (amount > 0),
  provider text not null check (provider in ('orange_money', 'wave', 'manual')),
  recipient_phone text,
  status text not null default 'pending_authorization' check (status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid', 'failed', 'cancelled')),
  mode text not null default 'manual' check (mode in ('manual', 'automatic')),
  idempotency_key text not null unique,
  provider_reference text,
  manual_method text check (manual_method is null or manual_method in ('orange_money', 'wave', 'especes', 'virement', 'autre')),
  manual_reference text,
  failure_reason text,
  attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  authorized_at timestamptz,
  authorized_by uuid,
  sent_at timestamptz,
  paid_at timestamptz,
  paid_by uuid,
  updated_at timestamptz not null default now(),
  check (status <> 'paid' or paid_at is not null),
  check (status <> 'paid' or provider_reference is not null or manual_reference is not null)
);
create unique index if not exists customer_refunds_one_live_idx on public.customer_refunds (source, source_id)
  where source_id is not null and status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid');
create index if not exists customer_refunds_status_idx on public.customer_refunds (status, created_at);
create index if not exists customer_refunds_order_idx on public.customer_refunds (order_id);

create table if not exists public.customer_refund_events (
  id bigserial primary key,
  refund_id uuid not null references public.customer_refunds(id) on delete cascade,
  event text not null,
  actor uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists customer_refund_events_idx on public.customer_refund_events (refund_id, id);

do $$
declare t text;
begin
  foreach t in array array['refund_settings', 'customer_refunds', 'customer_refund_events'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())))$p$, t || '_admin_select', t);
  end loop;
end $$;
grant usage, select on sequence public.customer_refund_events_id_seq to service_role;

create or replace function ezial_private.trg_customer_refunds_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Un remboursement ne se supprime pas.' using errcode = 'P0001'; end if;
  if new.amount is distinct from old.amount or new.order_id is distinct from old.order_id or new.idempotency_key is distinct from old.idempotency_key
     or new.reference is distinct from old.reference or new.provider is distinct from old.provider or new.source is distinct from old.source
     or new.source_id is distinct from old.source_id then
    raise exception 'Montant, commande, moyen et clé d''un remboursement sont figés.' using errcode = 'P0001';
  end if;
  if new.recipient_phone is distinct from old.recipient_phone and old.status <> 'pending_authorization' then
    raise exception 'Le numéro ne se modifie qu''avant l''autorisation.' using errcode = 'P0001';
  end if;
  if old.status in ('paid', 'cancelled') and new.status is distinct from old.status then
    raise exception 'Un remboursement terminé ne change plus de statut.' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists a_customer_refunds_guard on public.customer_refunds;
create trigger a_customer_refunds_guard before update or delete on public.customer_refunds for each row execute function ezial_private.trg_customer_refunds_guard();

create or replace function ezial_private.refund_event(p_refund uuid, p_event text, p_actor uuid, p_detail jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.customer_refund_events (refund_id, event, actor, detail) values (p_refund, p_event, p_actor, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function ezial_private.refund_event(uuid, text, uuid, jsonb) from public, anon, authenticated;

-- Reste remboursable d'une commande : total payé moins les remboursements vivants.
create or replace function ezial_private.refundable_left(p_order uuid, p_except uuid default null) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select o.total_amount from public.orders o where o.id = p_order), 0)::integer
       - coalesce((select sum(r.amount) from public.customer_refunds r where r.order_id = p_order and r.status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid')
                    and (p_except is null or r.id <> p_except)), 0)::integer;
$$;
revoke all on function ezial_private.refundable_left(uuid, uuid) from public, anon, authenticated;

create or replace function ezial_private.refund_auto_ok(p_provider text, p_amount integer, p_phone text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(s.auto_enabled, false) and p_phone is not null and p_amount <= s.max_auto_fcfa
     and ((p_provider = 'orange_money' and s.orange_enabled) or (p_provider = 'wave' and s.wave_enabled))
    from public.refund_settings s where s.id;
$$;
revoke all on function ezial_private.refund_auto_ok(text, integer, text) from public, anon, authenticated;

-- Création (jamais bloquante pour la réclamation ou l'annulation). Renvoie l'id ou NULL (alerte Admin avec la raison).
create or replace function ezial_private.create_customer_refund(p_source text, p_source_id uuid, p_amount integer default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_order uuid; v_amount integer := p_amount; v_provider text; v_phone text; v_id uuid; v_ref text; v_block text[] := array[]::text[]; v_left integer; v_alert_req uuid;
begin
  if p_source = 'claim' then
    select c.order_id, coalesce(v_amount, c.refund_amount::integer, (select oi.line_total from public.order_items oi where oi.id = c.order_item_id)) into v_order, v_amount from public.order_claims c where c.id = p_source_id;
  elsif p_source = 'shop_cancellation' then
    select c.order_id, coalesce(v_amount, c.part_amount) into v_order, v_amount from public.order_shop_cancellations c where c.id = p_source_id;
  end if;
  if v_order is null then return null; end if;
  select * into o from public.orders where id = v_order;
  if v_amount is null or v_amount <= 0 then v_block := array_append(v_block, 'montant à saisir'); end if;
  if o.payment_status is distinct from 'paid' then v_block := array_append(v_block, 'paiement initial non confirmé'); end if;
  v_left := ezial_private.refundable_left(v_order);
  if v_amount is not null and v_amount > v_left then v_block := array_append(v_block, 'montant supérieur au reste remboursable (' || v_left || ' FCFA)'); end if;
  if exists (select 1 from public.customer_refunds r where r.source = p_source and r.source_id = p_source_id and r.status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid')) then v_block := array_append(v_block, 'remboursement déjà existant'); end if;
  if coalesce(array_length(v_block, 1), 0) > 0 then
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_blocked:' || p_source || ':' || p_source_id || ':' || md5(array_to_string(v_block, '|')), null, v_order,
      jsonb_build_object('type', 'remboursement', 'source', p_source, 'sourceId', p_source_id, 'orderNumber', o.order_number, 'reasons', to_jsonb(v_block), 'action', 'Remboursement à créer à la main'));
    return null;
  end if;
  v_provider := case when o.payment_method in ('orange_money', 'wave') then o.payment_method else 'manual' end;
  v_phone := ezial_private.normalize_whatsapp_phone(o.phone);
  v_ref := 'RB-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.customer_refunds (reference, source, source_id, order_id, customer_id, amount, provider, recipient_phone, idempotency_key)
  values (v_ref, p_source, p_source_id, v_order, o.customer_id, v_amount, v_provider, v_phone, 'refund:' || p_source || ':' || coalesce(p_source_id::text, v_ref) || ':' || ((select count(*) from public.customer_refunds x where x.source = p_source and x.source_id is not distinct from p_source_id) + 1))
  returning id into v_id;
  perform ezial_private.refund_event(v_id, 'created', null, jsonb_build_object('amount', v_amount, 'provider', v_provider));
  if v_provider <> 'manual' and ezial_private.refund_auto_ok(v_provider, v_amount, v_phone) then
    update public.customer_refunds set status = 'authorized', mode = 'automatic', authorized_at = now() where id = v_id;
    perform ezial_private.refund_event(v_id, 'auto_authorized', null, '{}'::jsonb);
  else
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_manual:' || v_id, null, v_order,
      jsonb_build_object('type', 'remboursement', 'refundId', v_id, 'reference', v_ref, 'amount', v_amount, 'provider', v_provider, 'orderNumber', o.order_number, 'action', 'À rembourser : autoriser ou payer à la main'));
  end if;
  return v_id;
exception when unique_violation then
  return null;
end; $$;
revoke all on function ezial_private.create_customer_refund(text, uuid, integer) from public, anon, authenticated;

-- Déclencheurs d'origine (jamais bloquants).
create or replace function ezial_private.trg_refund_from_claim() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform ezial_private.create_customer_refund('claim', new.id, null);
  exception when others then
    begin perform ezial_private.raise_admin_alert('payment_alert', 'refund_error:claim:' || new.id, null, new.order_id, jsonb_build_object('type', 'remboursement', 'error', left(sqlerrm, 200)));
    exception when others then null; end;
  end;
  return null;
end; $$;
create or replace function ezial_private.trg_refund_from_cancellation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin perform ezial_private.create_customer_refund('shop_cancellation', new.id, null);
  exception when others then
    begin perform ezial_private.raise_admin_alert('payment_alert', 'refund_error:cancel:' || new.id, null, new.order_id, jsonb_build_object('type', 'remboursement', 'error', left(sqlerrm, 200)));
    exception when others then null; end;
  end;
  return null;
end; $$;
-- Ancien circuit manuel utilisé : plus rien à envoyer pour cette annulation.
create or replace function ezial_private.trg_refund_legacy_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.customer_refunds set status = 'cancelled', failure_reason = 'Remboursé par l''ancien circuit manuel'
   where source = 'shop_cancellation' and source_id = new.id and status in ('pending_authorization', 'authorized');
  return null;
end; $$;
revoke all on function ezial_private.trg_refund_from_claim(), ezial_private.trg_refund_from_cancellation(), ezial_private.trg_refund_legacy_done() from public, anon, authenticated;

drop trigger if exists z_refund_from_claim on public.order_claims;
create trigger z_refund_from_claim after update of status on public.order_claims
  for each row when (new.status = 'approuvee' and old.status is distinct from 'approuvee') execute function ezial_private.trg_refund_from_claim();
drop trigger if exists z_refund_from_cancellation on public.order_shop_cancellations;
create trigger z_refund_from_cancellation after insert or update of refund_status on public.order_shop_cancellations
  for each row when (new.refund_status = 'to_refund') execute function ezial_private.trg_refund_from_cancellation();
drop trigger if exists z_refund_legacy_done on public.order_shop_cancellations;
create trigger z_refund_legacy_done after update of refund_status on public.order_shop_cancellations
  for each row when (new.refund_status = 'refunded' and old.refund_status is distinct from 'refunded') execute function ezial_private.trg_refund_legacy_done();

-- Une fois remboursé : la réclamation passe « remboursée », l'annulation « remboursée » (jamais bloquant).
create or replace function ezial_private.refund_after_paid(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds; v_method text;
begin
  select * into r from public.customer_refunds where id = p_id;
  if r.id is null then return; end if;
  v_method := coalesce(r.manual_method, case when r.provider in ('orange_money', 'wave') then r.provider else 'autre' end);
  begin
    if r.source = 'claim' then
      update public.order_claims set status = 'remboursee', refund_amount = r.amount, resolved_at = now(), updated_at = now() where id = r.source_id and status <> 'remboursee';
      begin
        insert into public.order_claim_events (claim_id, old_status, new_status, note, changed_by, changed_by_role) values (r.source_id, 'approuvee', 'remboursee', 'Remboursement ' || r.reference, null, 'admin');
      exception when others then null; end;
    elsif r.source = 'shop_cancellation' then
      update public.order_shop_cancellations set refund_status = 'refunded', refunded_at = now(), refund_method = v_method, refund_reference = coalesce(r.manual_reference, r.provider_reference) where id = r.source_id and refund_status <> 'refunded';
    end if;
  exception when others then
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_sync_failed:' || r.id, null, r.order_id, jsonb_build_object('type', 'remboursement', 'reference', r.reference, 'action', 'Remboursement payé mais statut de la réclamation à mettre à jour'));
  end;
end; $$;
revoke all on function ezial_private.refund_after_paid(uuid) from public, anon, authenticated;

-- Service d'envoi (service_role).
create or replace function public.customer_refund_claim(p_providers text[], p_limit integer default 5) returns setof public.customer_refunds
language plpgsql security definer set search_path = '' as $$
declare s public.refund_settings;
begin
  select * into s from public.refund_settings where id;
  if not coalesce(s.auto_enabled, false) then return; end if;
  return query
    with due as (
      select r.id from public.customer_refunds r
       where r.status = 'authorized' and r.provider = any (coalesce(p_providers, array[]::text[]))
         and ((r.provider = 'orange_money' and s.orange_enabled) or (r.provider = 'wave' and s.wave_enabled)) and r.attempts < 3 and r.recipient_phone is not null
       order by r.created_at limit greatest(1, least(coalesce(p_limit, 5), 20)) for update skip locked)
    update public.customer_refunds r set status = 'processing', attempts = r.attempts + 1, sent_at = now(), locked_until = now() + interval '10 minutes'
      from due where r.id = due.id returning r.*;
end; $$;

create or replace function public.customer_refund_complete(p_id uuid, p_outcome text, p_provider_reference text default null, p_error text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds;
begin
  select * into r from public.customer_refunds where id = p_id for update;
  if r.id is null or r.status <> 'processing' then return coalesce(r.status, 'not_found'); end if;
  if p_outcome = 'accepted' then
    update public.customer_refunds set provider_reference = coalesce(p_provider_reference, provider_reference), locked_until = null where id = r.id;
    perform ezial_private.refund_event(r.id, 'accepted_by_provider', null, jsonb_build_object('providerReference', p_provider_reference));
    return 'processing';
  elsif p_outcome = 'retryable_before_send' and r.attempts < 3 then
    update public.customer_refunds set status = 'authorized', locked_until = null, failure_reason = left(p_error, 300) where id = r.id;
    perform ezial_private.refund_event(r.id, 'retry_before_send', null, jsonb_build_object('error', left(p_error, 200)));
    return 'authorized';
  elsif p_outcome = 'uncertain' then
    update public.customer_refunds set status = 'uncertain', locked_until = null, failure_reason = left(p_error, 300) where id = r.id;
    perform ezial_private.refund_event(r.id, 'uncertain', null, jsonb_build_object('error', left(p_error, 200)));
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_uncertain:' || r.id, null, r.order_id, jsonb_build_object('type', 'remboursement', 'refundId', r.id, 'reference', r.reference, 'amount', r.amount, 'action', 'Résultat incertain : ne pas renvoyer, vérifier dans l''application de paiement'));
    return 'uncertain';
  else
    update public.customer_refunds set status = 'failed', locked_until = null, failure_reason = left(coalesce(p_error, 'échec'), 300) where id = r.id;
    perform ezial_private.refund_event(r.id, 'failed', null, jsonb_build_object('error', left(coalesce(p_error, ''), 200)));
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_failed:' || r.id, null, r.order_id, jsonb_build_object('type', 'remboursement', 'refundId', r.id, 'reference', r.reference, 'amount', r.amount, 'action', 'Remboursement échoué : payer à la main'));
    return 'failed';
  end if;
end; $$;

create or replace function public.customer_refund_to_reconcile(p_limit integer default 20) returns setof public.customer_refunds
language sql stable security definer set search_path = '' as $$
  select * from public.customer_refunds where status in ('processing', 'uncertain') and provider in ('orange_money', 'wave') order by updated_at limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function public.customer_refund_resolve(p_id uuid, p_status text, p_provider_reference text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds;
begin
  select * into r from public.customer_refunds where id = p_id for update;
  if r.id is null or r.status not in ('processing', 'uncertain') then return coalesce(r.status, 'not_found'); end if;
  if p_status = 'succeeded' then
    update public.customer_refunds set status = 'paid', paid_at = now(), provider_reference = coalesce(p_provider_reference, provider_reference), locked_until = null where id = r.id;
    perform ezial_private.refund_event(r.id, 'paid_confirmed', null, jsonb_build_object('providerReference', p_provider_reference));
    update public.admin_alerts set status = 'resolved', resolved_at = now() where dedupe_key in ('refund_uncertain:' || r.id, 'refund_manual:' || r.id) and status = 'open';
    perform ezial_private.refund_after_paid(r.id);
    return 'paid';
  elsif p_status = 'failed' then
    update public.customer_refunds set status = 'failed', failure_reason = 'Refusé par le fournisseur de paiement', locked_until = null where id = r.id;
    perform ezial_private.refund_event(r.id, 'failed_confirmed', null, '{}'::jsonb);
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_failed:' || r.id, null, r.order_id, jsonb_build_object('type', 'remboursement', 'refundId', r.id, 'reference', r.reference, 'amount', r.amount, 'action', 'Remboursement échoué : payer à la main'));
    return 'failed';
  end if;
  return r.status;
end; $$;

create or replace function public.customer_refunds_maintenance() returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select id, order_id, reference, amount from public.customer_refunds where status = 'processing' and locked_until < now() and provider_reference is null loop
    update public.customer_refunds set status = 'uncertain', locked_until = null, failure_reason = 'Aucune réponse : résultat incertain' where id = r.id;
    perform ezial_private.refund_event(r.id, 'uncertain_timeout', null, '{}'::jsonb);
    perform ezial_private.raise_admin_alert('payment_alert', 'refund_uncertain:' || r.id, null, r.order_id, jsonb_build_object('type', 'remboursement', 'refundId', r.id, 'reference', r.reference, 'amount', r.amount, 'action', 'Résultat incertain : ne pas renvoyer, vérifier dans l''application de paiement'));
  end loop;
end; $$;

revoke all on function public.customer_refund_claim(text[], integer), public.customer_refund_complete(uuid, text, text, text), public.customer_refund_to_reconcile(integer),
  public.customer_refund_resolve(uuid, text, text), public.customer_refunds_maintenance() from public, anon, authenticated;
grant execute on function public.customer_refund_claim(text[], integer), public.customer_refund_complete(uuid, text, text, text), public.customer_refund_to_reconcile(integer),
  public.customer_refund_resolve(uuid, text, text), public.customer_refunds_maintenance() to service_role;

-- Actions de l'administration.
create or replace function public.admin_customer_refunds(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select r.id, r.reference, r.source, r.amount, r.provider, r.status, r.mode, r.recipient_phone, r.created_at, r.authorized_at, r.sent_at, r.paid_at, r.provider_reference,
           r.manual_method, r.manual_reference, r.failure_reason, r.attempts, o.order_number, btrim(coalesce(o.first_name, '') || ' ' || coalesce(o.last_name, '')) as customer_name, o.phone as order_phone, o.payment_method,
           (select jsonb_agg(jsonb_build_object('event', e.event, 'at', e.created_at, 'detail', e.detail) order by e.id) from public.customer_refund_events e where e.refund_id = r.id) as events
      from public.customer_refunds r join public.orders o on o.id = r.order_id
     where p_status is null or r.status = p_status order by r.created_at desc limit 300) x), '[]'::jsonb);
end; $$;

create or replace function public.admin_set_refund_recipient(p_id uuid, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare v text := ezial_private.normalize_whatsapp_phone(p_phone);
begin
  perform ezial_private.assert_admin();
  if v is null then raise exception 'Numéro invalide : 9 chiffres commençant par 7.' using errcode = 'P0001'; end if;
  update public.customer_refunds set recipient_phone = v where id = p_id and status = 'pending_authorization';
  if not found then raise exception 'Le numéro ne se modifie qu''avant l''autorisation.' using errcode = 'P0001'; end if;
  perform ezial_private.refund_event(p_id, 'recipient_changed', (select auth.uid()), '{}'::jsonb);
end; $$;

create or replace function public.admin_authorize_customer_refund(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds;
begin
  perform ezial_private.assert_admin();
  select * into r from public.customer_refunds where id = p_id for update;
  if r.id is null or r.status <> 'pending_authorization' then raise exception 'Remboursement introuvable ou déjà traité.' using errcode = 'P0001'; end if;
  if r.provider = 'manual' then raise exception 'Moyen de paiement non automatisable : enregistrez le remboursement fait à la main.' using errcode = 'P0001'; end if;
  if r.recipient_phone is null then raise exception 'Indiquez d''abord le numéro du client.' using errcode = 'P0001'; end if;
  update public.customer_refunds set status = 'authorized', mode = 'automatic', authorized_at = now(), authorized_by = (select auth.uid()) where id = r.id;
  perform ezial_private.refund_event(r.id, 'authorized', (select auth.uid()), '{}'::jsonb);
end; $$;

create or replace function public.admin_record_manual_refund(p_id uuid, p_method text, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds;
begin
  perform ezial_private.assert_admin();
  if p_method not in ('orange_money', 'wave', 'especes', 'virement', 'autre') then raise exception 'Moyen de paiement invalide.' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_reference, '')), '') is null then raise exception 'La référence du remboursement est obligatoire.' using errcode = 'P0001'; end if;
  select * into r from public.customer_refunds where id = p_id for update;
  if r.id is null or r.status not in ('pending_authorization', 'uncertain', 'failed') then raise exception 'Remboursement introuvable, déjà fait ou en cours d''envoi.' using errcode = 'P0001'; end if;
  update public.customer_refunds set status = 'paid', paid_at = now(), paid_by = (select auth.uid()), manual_method = p_method, manual_reference = left(btrim(p_reference), 120), locked_until = null where id = r.id;
  perform ezial_private.refund_event(r.id, 'paid_manual', (select auth.uid()), jsonb_build_object('method', p_method));
  update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()) where order_id = r.order_id and kind = 'payment_alert' and status = 'open' and payload->>'type' = 'remboursement';
  perform ezial_private.refund_after_paid(r.id);
end; $$;

create or replace function public.admin_cancel_customer_refund(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.customer_refunds set status = 'cancelled', failure_reason = left(coalesce(p_reason, 'annulé'), 300) where id = p_id and status in ('pending_authorization', 'authorized', 'failed');
  if not found then raise exception 'Annulation impossible : remboursement en cours, incertain, payé ou introuvable.' using errcode = 'P0001'; end if;
  perform ezial_private.refund_event(p_id, 'cancelled', (select auth.uid()), jsonb_build_object('reason', left(coalesce(p_reason, ''), 200)));
end; $$;

-- Création à la main (montant à saisir) pour une réclamation approuvée ou une annulation.
create or replace function public.admin_create_customer_refund(p_source text, p_source_id uuid, p_amount integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform ezial_private.assert_admin();
  if p_source not in ('claim', 'shop_cancellation') then raise exception 'Origine invalide.' using errcode = 'P0001'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Montant invalide.' using errcode = 'P0001'; end if;
  v := ezial_private.create_customer_refund(p_source, p_source_id, p_amount);
  if v is null then raise exception 'Création impossible : voir l''alerte Admin pour la raison.' using errcode = 'P0001'; end if;
  return v;
end; $$;

create or replace function public.admin_set_refund_switches(p_auto boolean, p_orange boolean, p_wave boolean, p_max integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.refund_settings set auto_enabled = coalesce(p_auto, false), orange_enabled = coalesce(p_auto, false) and coalesce(p_orange, false), wave_enabled = coalesce(p_auto, false) and coalesce(p_wave, false),
    max_auto_fcfa = least(greatest(coalesce(p_max, max_auto_fcfa), 0), 500000), updated_at = now() where id;
end; $$;

revoke all on function public.admin_customer_refunds(text), public.admin_set_refund_recipient(uuid, text), public.admin_authorize_customer_refund(uuid), public.admin_record_manual_refund(uuid, text, text),
  public.admin_cancel_customer_refund(uuid, text), public.admin_create_customer_refund(text, uuid, integer), public.admin_set_refund_switches(boolean, boolean, boolean, integer) from public, anon;
grant execute on function public.admin_customer_refunds(text), public.admin_set_refund_recipient(uuid, text), public.admin_authorize_customer_refund(uuid), public.admin_record_manual_refund(uuid, text, text),
  public.admin_cancel_customer_refund(uuid, text), public.admin_create_customer_refund(text, uuid, integer), public.admin_set_refund_switches(boolean, boolean, boolean, integer) to authenticated;

select cron.schedule('customer-refunds-maintenance', '*/5 * * * *', 'select public.customer_refunds_maintenance();');

commit;

-- Vérification (6 lignes « ok » à true) :
select 'tables' as controle, to_regclass('public.customer_refunds') is not null and to_regclass('public.refund_settings') is not null as ok
union all select 'interrupteurs éteints', not (select auto_enabled or orange_enabled or wave_enabled from public.refund_settings)
union all select 'anon sans accès', not has_table_privilege('anon', 'public.customer_refunds', 'select') and not has_table_privilege('authenticated', 'public.customer_refunds', 'insert')
union all select 'envoi : clé serveur seulement', not has_function_privilege('authenticated', 'public.customer_refund_claim(text[], integer)', 'execute') and has_function_privilege('service_role', 'public.customer_refund_claim(text[], integer)', 'execute')
union all select 'un seul remboursement vivant par origine', exists (select 1 from pg_indexes where indexname = 'customer_refunds_one_live_idx')
union all select 'déclencheurs d''origine', (select count(*) from pg_trigger where tgname in ('z_refund_from_claim', 'z_refund_from_cancellation', 'z_refund_legacy_done') and not tgisinternal) = 3;

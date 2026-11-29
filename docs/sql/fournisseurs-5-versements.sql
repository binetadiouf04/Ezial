-- ============================================================================
-- Fournisseurs — phase 5 : VERSEMENTS AUX FOURNISSEURS (Orange Money / Wave / manuel), TOUS LES INTERRUPTEURS ÉTEINTS
--
-- Montant dû = somme des prix fournisseur FIGÉS de la commande (order_supplier_lines.line_cost = prix × quantité), jamais de commission
-- vendeur, jamais mélangé aux versements vendeurs (seller_payouts). Déclencheur : le livreur indique « en route vers le fournisseur »
-- (supplier_pickup_stops.status = 'en_route'). À ce moment le serveur vérifie les conditions (demande confirmée, commande non annulée,
-- paiement du client confirmé, fournisseur actif, prix connus, aucun versement déjà vivant) puis :
--   * crée un versement « en attente d'autorisation » (jamais d'envoi par défaut) ;
--   * ne l'autorise automatiquement QUE si trois interrupteurs sont allumés (paiements automatiques + fournisseur de paiement +
--     paiement automatique de CE fournisseur, dont les coordonnées doivent être vérifiées) ;
--   * sinon alerte Admin « à payer manuellement » : l'administration paie à la main puis enregistre la référence.
-- Sûreté : un seul versement vivant par demande (index unique partiel), clé d'idempotence unique, verrou de ligne, un envoi interrompu ou
-- incertain n'est JAMAIS renvoyé à l'aveugle (il passe « incertain » et se rapproche), un fournisseur n'est « payé » qu'après confirmation
-- du fournisseur de paiement ou enregistrement manuel avec référence. Aucun message WhatsApp de paiement. Journal d'audit à chaque étape.
-- Incidents et remboursements fournisseurs suivis séparément (supplier_incidents).
-- Prérequis : fournisseurs-1, 3 et 4. Retour arrière : fournisseurs-5-versements-retour.sql. Une seule transaction.
-- ============================================================================
begin;

do $$
begin
  if to_regclass('public.supplier_pickup_stops') is null then
    raise exception 'fournisseurs-4-missions.sql doit être exécuté avant : rien n''a été modifié.';
  end if;
end $$;

-- ── 1. Tables ───────────────────────────────────────────────────────────────
create table if not exists public.supplier_payouts (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  supplier_request_id uuid not null references public.supplier_requests(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  amount integer not null check (amount > 0),
  provider text not null check (provider in ('orange_money', 'wave', 'manual')),
  recipient_phone text,
  beneficiary_name text,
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
-- Un seul versement « vivant » par demande fournisseur : empêche tout double paiement, même en cas d'accès simultanés.
create unique index if not exists supplier_payouts_one_live_idx on public.supplier_payouts (supplier_request_id)
  where status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid');
create index if not exists supplier_payouts_status_idx on public.supplier_payouts (status, created_at);

create table if not exists public.supplier_payout_events (
  id bigserial primary key,
  payout_id uuid not null references public.supplier_payouts(id) on delete cascade,
  event text not null,
  actor uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists supplier_payout_events_payout_idx on public.supplier_payout_events (payout_id, id);

create table if not exists public.supplier_incidents (
  id uuid primary key default gen_random_uuid(),
  supplier_request_id uuid not null references public.supplier_requests(id) on delete restrict,
  order_id uuid references public.orders(id) on delete set null,
  kind text not null check (kind in ('unavailable_after_payment', 'wrong_item', 'defective', 'late', 'other')),
  amount integer check (amount is null or amount >= 0),
  refund_status text not null default 'none' check (refund_status in ('none', 'to_refund', 'refunded')),
  refund_reference text,
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_by uuid,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (refund_status <> 'refunded' or refund_reference is not null)
);

do $$
declare t text;
begin
  foreach t in array array['supplier_payouts', 'supplier_payout_events', 'supplier_incidents'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())) or exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin' and not coalesce(p.is_suspended, false)))$p$, t || '_admin_select', t);
  end loop;
end $$;
grant usage, select on sequence public.supplier_payout_events_id_seq to service_role;

-- Un versement ne se supprime jamais ; seuls statut et références évoluent (montant, fournisseur, bénéficiaire figés).
create or replace function ezial_private.trg_supplier_payouts_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Un versement fournisseur ne se supprime pas.' using errcode = 'P0001'; end if;
  if new.amount is distinct from old.amount or new.supplier_request_id is distinct from old.supplier_request_id or new.supplier_id is distinct from old.supplier_id
     or new.order_id is distinct from old.order_id or new.idempotency_key is distinct from old.idempotency_key or new.reference is distinct from old.reference
     or new.recipient_phone is distinct from old.recipient_phone or new.provider is distinct from old.provider then
    raise exception 'Montant, fournisseur, bénéficiaire et clé d''un versement sont figés.' using errcode = 'P0001';
  end if;
  if old.status in ('paid', 'cancelled') and new.status is distinct from old.status then
    raise exception 'Un versement terminé ne change plus de statut.' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end; $$;
drop trigger if exists a_supplier_payouts_guard on public.supplier_payouts;
create trigger a_supplier_payouts_guard before update or delete on public.supplier_payouts for each row execute function ezial_private.trg_supplier_payouts_guard();

create or replace function ezial_private.payout_event(p_payout uuid, p_event text, p_actor uuid, p_detail jsonb default '{}'::jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.supplier_payout_events (payout_id, event, actor, detail) values (p_payout, p_event, p_actor, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function ezial_private.payout_event(uuid, text, uuid, jsonb) from public, anon, authenticated;

-- ── 2. Calculs et conditions (côté serveur uniquement) ──────────────────────
create or replace function ezial_private.supplier_payout_amount(p_request_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when bool_or(l.cost_missing or l.line_cost is null) then null else coalesce(sum(l.line_cost), 0)::integer end
    from public.supplier_request_lines rl join public.order_supplier_lines l on l.id = rl.order_supplier_line_id where rl.request_id = p_request_id;
$$;
revoke all on function ezial_private.supplier_payout_amount(uuid) from public, anon, authenticated;

-- Raisons qui empêchent de créer le versement (vide = tout est réuni).
create or replace function ezial_private.supplier_payout_blockers(p_request_id uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare r public.supplier_requests; o public.orders; su public.suppliers; v_amount integer; v_out text[] := array[]::text[];
begin
  select * into r from public.supplier_requests where id = p_request_id;
  if r.id is null then return array['demande introuvable']; end if;
  select * into o from public.orders where id = r.order_id;
  select * into su from public.suppliers where id = r.supplier_id;
  if r.status <> 'confirmed' then v_out := array_append(v_out, 'demande fournisseur non confirmée'); end if;
  if not exists (select 1 from public.supplier_pickup_stops s where s.supplier_request_id = r.id and s.status in ('en_route', 'picked_up')) then v_out := array_append(v_out, 'livreur pas encore en route vers le fournisseur'); end if;
  if o.id is null or o.status = 'cancelled' then v_out := array_append(v_out, 'commande annulée'); end if;
  if o.id is not null and o.payment_status is distinct from 'paid' then v_out := array_append(v_out, 'paiement du client non confirmé'); end if;
  if su.id is null or not su.is_active then v_out := array_append(v_out, 'fournisseur inactif'); end if;
  v_amount := ezial_private.supplier_payout_amount(r.id);
  if v_amount is null then v_out := array_append(v_out, 'prix fournisseur manquant'); elsif v_amount <= 0 then v_out := array_append(v_out, 'montant nul'); end if;
  if exists (select 1 from public.supplier_payouts p where p.supplier_request_id = r.id and p.status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid')) then v_out := array_append(v_out, 'versement déjà existant'); end if;
  if exists (select 1 from public.supplier_incidents i where i.supplier_request_id = r.id and i.status = 'open') then v_out := array_append(v_out, 'incident ouvert sur cette demande'); end if;
  return v_out;
end; $$;
revoke all on function ezial_private.supplier_payout_blockers(uuid) from public, anon, authenticated;

-- Paiement automatique possible ? Trois interrupteurs + fournisseur de paiement + coordonnées vérifiées.
create or replace function ezial_private.supplier_payout_auto_ok(p_supplier uuid, p_provider text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(s.auto_payments_enabled, false)
     and ((p_provider = 'orange_money' and coalesce(s.orange_payouts_enabled, false)) or (p_provider = 'wave' and coalesce(s.wave_payouts_enabled, false)))
     and coalesce(su.auto_payments_enabled, false) and su.is_active and su.preferred_payment_provider = p_provider
     and su.payment_verified_at is not null and su.payment_phone is not null and nullif(btrim(su.payment_beneficiary_name), '') is not null
    from public.supplier_automation_settings s, public.suppliers su where s.id and su.id = p_supplier;
$$;
revoke all on function ezial_private.supplier_payout_auto_ok(uuid, text) from public, anon, authenticated;

-- Création du versement à partir d'une demande (appelée au départ du livreur ou à la main). JAMAIS bloquant ; renvoie l'id ou NULL.
create or replace function ezial_private.create_supplier_payout(p_request_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r public.supplier_requests; su public.suppliers; v_block text[]; v_amount integer; v_id uuid; v_provider text; v_ref text; v_auto boolean;
begin
  select * into r from public.supplier_requests where id = p_request_id for update;
  if r.id is null then return null; end if;
  v_block := ezial_private.supplier_payout_blockers(r.id);
  if coalesce(array_length(v_block, 1), 0) > 0 then
    -- Seul « livreur pas encore en route » est attendu à ce stade ; tout autre motif est signalé à l'administration.
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_blocked:' || r.id || ':' || md5(array_to_string(v_block, '|')), r.id, r.order_id,
      jsonb_build_object('reference', r.reference, 'supplierName', r.supplier_name, 'reasons', to_jsonb(v_block)));
    return null;
  end if;
  select * into su from public.suppliers where id = r.supplier_id;
  v_amount := ezial_private.supplier_payout_amount(r.id);
  v_provider := coalesce(su.preferred_payment_provider, 'manual');
  v_ref := 'SP-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.supplier_payouts (reference, supplier_request_id, order_id, supplier_id, amount, provider, recipient_phone, beneficiary_name, idempotency_key)
  values (v_ref, r.id, r.order_id, r.supplier_id, v_amount, v_provider, su.payment_phone, su.payment_beneficiary_name, 'supplier-payout:' || r.id || ':' || ((select count(*) from public.supplier_payouts x where x.supplier_request_id = r.id) + 1))
  returning id into v_id;
  perform ezial_private.payout_event(v_id, 'created', null, jsonb_build_object('amount', v_amount, 'provider', v_provider));
  v_auto := v_provider <> 'manual' and ezial_private.supplier_payout_auto_ok(r.supplier_id, v_provider);
  if v_auto then
    update public.supplier_payouts set status = 'authorized', mode = 'automatic', authorized_at = now() where id = v_id;
    perform ezial_private.payout_event(v_id, 'auto_authorized', null, '{}'::jsonb);
  else
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_manual:' || v_id, r.id, r.order_id,
      jsonb_build_object('reference', r.reference, 'supplierName', r.supplier_name, 'amount', v_amount, 'payoutId', v_id, 'provider', v_provider, 'action', 'À payer manuellement ou à autoriser'));
  end if;
  return v_id;
exception when unique_violation then
  return null;
end; $$;
revoke all on function ezial_private.create_supplier_payout(uuid) from public, anon, authenticated;

create or replace function ezial_private.trg_supplier_stop_en_route() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform ezial_private.create_supplier_payout(new.supplier_request_id);
  exception when others then
    begin
      perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_error:' || new.supplier_request_id, new.supplier_request_id, null, jsonb_build_object('error', left(sqlerrm, 200)));
    exception when others then null;
    end;
  end;
  return null;
end; $$;
revoke all on function ezial_private.trg_supplier_stop_en_route() from public, anon, authenticated;
drop trigger if exists z_supplier_stop_en_route on public.supplier_pickup_stops;
create trigger z_supplier_stop_en_route after update of status on public.supplier_pickup_stops
  for each row when (new.status = 'en_route' and old.status is distinct from 'en_route') execute function ezial_private.trg_supplier_stop_en_route();

-- ── 3. Service d'envoi (service_role) ───────────────────────────────────────
-- Réserve les versements AUTORISÉS dont le fournisseur de paiement est prêt ET dont l'interrupteur est allumé (revérifié ici).
create or replace function public.supplier_payout_claim(p_providers text[], p_limit integer default 5) returns setof public.supplier_payouts
language plpgsql security definer set search_path = '' as $$
declare s public.supplier_automation_settings;
begin
  select * into s from public.supplier_automation_settings where id;
  if not coalesce(s.auto_payments_enabled, false) then return; end if;
  return query
    with due as (
      select p.id from public.supplier_payouts p
       where p.status = 'authorized' and p.provider = any (coalesce(p_providers, array[]::text[]))
         and ((p.provider = 'orange_money' and coalesce(s.orange_payouts_enabled, false)) or (p.provider = 'wave' and coalesce(s.wave_payouts_enabled, false)))
         and p.attempts < 3
       order by p.created_at limit greatest(1, least(coalesce(p_limit, 5), 20)) for update skip locked)
    update public.supplier_payouts p set status = 'processing', attempts = p.attempts + 1, sent_at = now(), locked_until = now() + interval '10 minutes'
      from due where p.id = due.id returning p.*;
end; $$;

-- Résultat d'un envoi : accepted (reste « en cours », attend la confirmation), rejected (échec définitif), retryable_before_send (rien n'est parti : re-autorisé),
-- uncertain (l'argent a pu partir : JAMAIS renvoyé, rapprochement).
create or replace function public.supplier_payout_complete(p_id uuid, p_outcome text, p_provider_reference text default null, p_error text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts;
begin
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status <> 'processing' then return coalesce(p.status, 'not_found'); end if;
  if p_outcome = 'accepted' then
    update public.supplier_payouts set provider_reference = coalesce(p_provider_reference, provider_reference), locked_until = null where id = p.id;
    perform ezial_private.payout_event(p.id, 'accepted_by_provider', null, jsonb_build_object('providerReference', p_provider_reference));
    return 'processing';
  elsif p_outcome = 'retryable_before_send' and p.attempts < 3 then
    update public.supplier_payouts set status = 'authorized', locked_until = null, failure_reason = left(p_error, 300) where id = p.id;
    perform ezial_private.payout_event(p.id, 'retry_before_send', null, jsonb_build_object('error', left(p_error, 200)));
    return 'authorized';
  elsif p_outcome = 'uncertain' then
    update public.supplier_payouts set status = 'uncertain', locked_until = null, failure_reason = left(p_error, 300) where id = p.id;
    perform ezial_private.payout_event(p.id, 'uncertain', null, jsonb_build_object('error', left(p_error, 200)));
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_uncertain:' || p.id, p.supplier_request_id, p.order_id,
      jsonb_build_object('payoutId', p.id, 'reference', p.reference, 'amount', p.amount, 'action', 'Résultat incertain : ne pas renvoyer, vérifier chez le fournisseur de paiement'));
    return 'uncertain';
  else
    update public.supplier_payouts set status = 'failed', locked_until = null, failure_reason = left(coalesce(p_error, 'échec'), 300) where id = p.id;
    perform ezial_private.payout_event(p.id, 'failed', null, jsonb_build_object('error', left(coalesce(p_error, ''), 200)));
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_failed:' || p.id, p.supplier_request_id, p.order_id,
      jsonb_build_object('payoutId', p.id, 'reference', p.reference, 'amount', p.amount, 'action', 'Versement échoué : payer à la main ou relancer'));
    return 'failed';
  end if;
end; $$;

-- Versements à rapprocher (acceptés ou incertains).
create or replace function public.supplier_payout_to_reconcile(p_limit integer default 20) returns setof public.supplier_payouts
language sql stable security definer set search_path = '' as $$
  select * from public.supplier_payouts where status in ('processing', 'uncertain') and provider in ('orange_money', 'wave')
   order by updated_at limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

-- Constat du fournisseur de paiement : succeeded -> payé ; failed -> échec ; pending / not_found -> inchangé (jamais de renvoi).
create or replace function public.supplier_payout_resolve(p_id uuid, p_status text, p_provider_reference text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts;
begin
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status not in ('processing', 'uncertain') then return coalesce(p.status, 'not_found'); end if;
  if p_status = 'succeeded' then
    update public.supplier_payouts set status = 'paid', paid_at = now(), provider_reference = coalesce(p_provider_reference, provider_reference), locked_until = null where id = p.id;
    perform ezial_private.payout_event(p.id, 'paid_confirmed', null, jsonb_build_object('providerReference', p_provider_reference));
    update public.admin_alerts set status = 'resolved', resolved_at = now() where dedupe_key in ('supplier_payout_uncertain:' || p.id, 'supplier_payout_manual:' || p.id) and status = 'open';
    return 'paid';
  elsif p_status = 'failed' then
    update public.supplier_payouts set status = 'failed', failure_reason = 'Refusé par le fournisseur de paiement', locked_until = null where id = p.id;
    perform ezial_private.payout_event(p.id, 'failed_confirmed', null, '{}'::jsonb);
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_failed:' || p.id, p.supplier_request_id, p.order_id,
      jsonb_build_object('payoutId', p.id, 'reference', p.reference, 'amount', p.amount, 'action', 'Versement échoué : payer à la main ou relancer'));
    return 'failed';
  end if;
  return p.status;
end; $$;

-- Maintenance : un envoi « en cours » resté sans réponse devient « incertain » (jamais renvoyé).
create or replace function public.supplier_payouts_maintenance() returns void
language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  for p in select id, supplier_request_id, order_id, reference, amount from public.supplier_payouts where status = 'processing' and locked_until < now() and provider_reference is null loop
    update public.supplier_payouts set status = 'uncertain', locked_until = null, failure_reason = 'Aucune réponse : résultat incertain' where id = p.id;
    perform ezial_private.payout_event(p.id, 'uncertain_timeout', null, '{}'::jsonb);
    perform ezial_private.raise_admin_alert('payment_alert', 'supplier_payout_uncertain:' || p.id, p.supplier_request_id, p.order_id,
      jsonb_build_object('payoutId', p.id, 'reference', p.reference, 'amount', p.amount, 'action', 'Résultat incertain : ne pas renvoyer, vérifier chez le fournisseur de paiement'));
  end loop;
end; $$;

revoke all on function public.supplier_payout_claim(text[], integer), public.supplier_payout_complete(uuid, text, text, text), public.supplier_payout_to_reconcile(integer),
  public.supplier_payout_resolve(uuid, text, text), public.supplier_payouts_maintenance() from public, anon, authenticated;
grant execute on function public.supplier_payout_claim(text[], integer), public.supplier_payout_complete(uuid, text, text, text), public.supplier_payout_to_reconcile(integer),
  public.supplier_payout_resolve(uuid, text, text), public.supplier_payouts_maintenance() to service_role;

-- ── 4. Actions de l'administration ──────────────────────────────────────────
-- Autoriser un versement en attente pour envoi automatique (nécessite que le fournisseur de paiement soit configuré et son interrupteur allumé pour partir).
create or replace function public.admin_authorize_supplier_payout(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts; su public.suppliers;
begin
  perform ezial_private.assert_admin();
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status <> 'pending_authorization' then raise exception 'Versement introuvable ou déjà traité.' using errcode = 'P0001'; end if;
  if p.provider = 'manual' then raise exception 'Ce fournisseur se paie à la main : utilisez « Enregistrer le paiement manuel ».' using errcode = 'P0001'; end if;
  select * into su from public.suppliers where id = p.supplier_id;
  if su.payment_verified_at is null or su.payment_phone is null or su.preferred_payment_provider is distinct from p.provider then
    raise exception 'Coordonnées de paiement du fournisseur non vérifiées.' using errcode = 'P0001';
  end if;
  update public.supplier_payouts set status = 'authorized', mode = 'automatic', authorized_at = now(), authorized_by = (select auth.uid()) where id = p.id;
  perform ezial_private.payout_event(p.id, 'authorized', (select auth.uid()), '{}'::jsonb);
end; $$;

-- Paiement fait à la main (hors plateforme) : référence obligatoire ; seul moyen avec la confirmation du fournisseur de paiement de passer à « payé ».
create or replace function public.admin_record_manual_supplier_payout(p_id uuid, p_method text, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts;
begin
  perform ezial_private.assert_admin();
  if p_method not in ('orange_money', 'wave', 'especes', 'virement', 'autre') then raise exception 'Moyen de paiement invalide.' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_reference, '')), '') is null then raise exception 'La référence du paiement est obligatoire.' using errcode = 'P0001'; end if;
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status not in ('pending_authorization', 'uncertain', 'failed') then raise exception 'Versement introuvable, déjà payé ou en cours d''envoi.' using errcode = 'P0001'; end if;
  update public.supplier_payouts set status = 'paid', paid_at = now(), paid_by = (select auth.uid()), manual_method = p_method, manual_reference = left(btrim(p_reference), 120), locked_until = null where id = p.id;
  perform ezial_private.payout_event(p.id, 'paid_manual', (select auth.uid()), jsonb_build_object('method', p_method));
  update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = (select auth.uid()) where request_id = p.supplier_request_id and kind = 'payment_alert' and status = 'open';
end; $$;

create or replace function public.admin_cancel_supplier_payout(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.supplier_payouts;
begin
  perform ezial_private.assert_admin();
  select * into p from public.supplier_payouts where id = p_id for update;
  if p.id is null or p.status not in ('pending_authorization', 'authorized', 'failed') then raise exception 'Annulation impossible : versement en cours, incertain ou payé.' using errcode = 'P0001'; end if;
  update public.supplier_payouts set status = 'cancelled', failure_reason = left(coalesce(p_reason, 'annulé'), 300) where id = p.id;
  perform ezial_private.payout_event(p.id, 'cancelled', (select auth.uid()), jsonb_build_object('reason', left(coalesce(p_reason, ''), 200)));
end; $$;

-- Interrupteurs : paiements automatiques (global et par fournisseur de paiement). Allumer exige la confirmation explicite côté page.
create or replace function public.admin_set_supplier_payment_switches(p_auto boolean, p_wave boolean, p_orange boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  update public.supplier_automation_settings set auto_payments_enabled = coalesce(p_auto, false), wave_payouts_enabled = coalesce(p_auto, false) and coalesce(p_wave, false),
    orange_payouts_enabled = coalesce(p_auto, false) and coalesce(p_orange, false), updated_at = now() where id;
end; $$;

create or replace function public.admin_supplier_payouts(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select p.id, p.reference, p.amount, p.provider, p.status, p.mode, p.created_at, p.authorized_at, p.sent_at, p.paid_at, p.provider_reference, p.manual_method, p.manual_reference, p.failure_reason, p.attempts,
           r.reference as request_reference, r.supplier_name, p.order_id, p.recipient_phone, p.beneficiary_name,
           (select jsonb_agg(jsonb_build_object('event', e.event, 'at', e.created_at, 'detail', e.detail) order by e.id) from public.supplier_payout_events e where e.payout_id = p.id) as events
      from public.supplier_payouts p join public.supplier_requests r on r.id = p.supplier_request_id
     where p_status is null or p.status = p_status order by p.created_at desc limit 200) x), '[]'::jsonb);
end; $$;

create or replace function public.admin_create_supplier_incident(p_request_id uuid, p_kind text, p_amount integer, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; r public.supplier_requests; v_paid boolean;
begin
  perform ezial_private.assert_admin();
  select * into r from public.supplier_requests where id = p_request_id;
  if r.id is null then raise exception 'Demande introuvable.' using errcode = 'P0001'; end if;
  v_paid := exists (select 1 from public.supplier_payouts where supplier_request_id = r.id and status = 'paid');
  insert into public.supplier_incidents (supplier_request_id, order_id, kind, amount, refund_status, note, created_by)
  values (r.id, r.order_id, p_kind, p_amount, case when v_paid and coalesce(p_amount, 0) > 0 then 'to_refund' else 'none' end, left(p_note, 500), (select auth.uid())) returning id into v_id;
  return v_id;
end; $$;

create or replace function public.admin_update_supplier_incident(p_id uuid, p_refund_status text, p_refund_reference text, p_resolve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  if p_refund_status = 'refunded' and nullif(btrim(coalesce(p_refund_reference, '')), '') is null then raise exception 'La référence du remboursement est obligatoire.' using errcode = 'P0001'; end if;
  update public.supplier_incidents set refund_status = coalesce(p_refund_status, refund_status), refund_reference = coalesce(nullif(btrim(p_refund_reference), ''), refund_reference),
    status = case when coalesce(p_resolve, false) then 'resolved' else status end, resolved_at = case when coalesce(p_resolve, false) then now() else resolved_at end where id = p_id;
end; $$;

revoke all on function public.admin_authorize_supplier_payout(uuid), public.admin_record_manual_supplier_payout(uuid, text, text), public.admin_cancel_supplier_payout(uuid, text),
  public.admin_set_supplier_payment_switches(boolean, boolean, boolean), public.admin_supplier_payouts(text), public.admin_create_supplier_incident(uuid, text, integer, text),
  public.admin_update_supplier_incident(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_authorize_supplier_payout(uuid), public.admin_record_manual_supplier_payout(uuid, text, text), public.admin_cancel_supplier_payout(uuid, text),
  public.admin_set_supplier_payment_switches(boolean, boolean, boolean), public.admin_supplier_payouts(text), public.admin_create_supplier_incident(uuid, text, integer, text),
  public.admin_update_supplier_incident(uuid, text, text, boolean) to authenticated;

select cron.schedule('supplier-payouts-maintenance', '*/5 * * * *', 'select public.supplier_payouts_maintenance();');

commit;

-- Vérification (6 lignes « ok » à true) :
select 'tables' as controle, to_regclass('public.supplier_payouts') is not null and to_regclass('public.supplier_payout_events') is not null and to_regclass('public.supplier_incidents') is not null as ok
union all select 'interrupteurs paiement éteints', not (select auto_payments_enabled or wave_payouts_enabled or orange_payouts_enabled from public.supplier_automation_settings)
union all select 'anon sans accès', not has_table_privilege('anon', 'public.supplier_payouts', 'select') and not has_table_privilege('authenticated', 'public.supplier_payouts', 'insert')
union all select 'envoi : clé serveur seulement', not has_function_privilege('authenticated', 'public.supplier_payout_claim(text[], integer)', 'execute') and has_function_privilege('service_role', 'public.supplier_payout_claim(text[], integer)', 'execute')
union all select 'un seul versement vivant par demande', exists (select 1 from pg_indexes where indexname = 'supplier_payouts_one_live_idx')
union all select 'déclencheur au départ du livreur', exists (select 1 from pg_trigger where tgname = 'z_supplier_stop_en_route' and not tgisinternal);

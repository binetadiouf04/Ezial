-- ============================================================================
-- Paiement par CARTE BANCAIRE (Visa / Mastercard) via Bictorys — page de paiement sécurisée Bictorys.
--
-- Ce qui est ajouté (rien de Wave / Orange Money n'est modifié) :
--   * moyen « card » accepté par les contraintes (commandes, tentatives, événements, état des API) ;
--   * card_payment_settings : interrupteur (ÉTEINT), frais Bictorys configurables (pour le suivi seulement :
--     ils ne changent jamais le total payé par le client, les commissions ni les versements), état de l'API ;
--   * une commande « card » est « à payer en ligne » (payment_required, même délai que pour Orange Money) :
--     préparation et livraison restent bloquées tant que le paiement n'est pas confirmé (règle existante) ;
--   * payments_create_card_transaction : tentative côté serveur (montant relu en base, propriétaire vérifié) ;
--   * payments_record_card_verification : statut constaté chez Bictorys → payments_confirm / payments_fail
--     EXISTANTS (contrôle du montant, double paiement, commande annulée : règles inchangées) ;
--   * rapprochement (webhook perdu, page abandonnée) : payments_card_candidates + tâche planifiée ;
--   * Ezial Admin : état, interrupteur, frais, suivi, remboursement (dashboard Bictorys ou API si activée).
--
-- Règles inchangées : confirmation des commandes (payments_confirm), stocks, commissions, versements vendeurs et
-- fournisseurs (une commande carte suit la règle déjà en place pour un moyen autre que Wave / Orange Money).
-- Aucune donnée de carte n'est stockée : la carte est saisie uniquement sur la page Bictorys.
-- create_order est modifié par remplacement de texte (une seule occurrence, sinon rien n'est modifié).
-- Retour arrière : paiement-carte-bictorys-retour.sql. Une seule transaction.
-- ============================================================================
begin;

-- 1. Contraintes : nouveau moyen « card » ---------------------------------------------------------------
alter table public.orders drop constraint if exists orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check (payment_method = any (array['wave', 'orange_money', 'paypal', 'card']));
alter table public.payment_transactions drop constraint if exists payment_transactions_provider_check;
alter table public.payment_transactions add constraint payment_transactions_provider_check check (provider = any (array['wave', 'orange_money', 'card']));
alter table public.payment_events drop constraint if exists payment_events_provider_check;
alter table public.payment_events add constraint payment_events_provider_check check (provider = any (array['wave', 'orange_money', 'card']));
alter table public.payment_anomalies drop constraint if exists payment_anomalies_kind_check;
alter table public.payment_anomalies add constraint payment_anomalies_kind_check check (kind = any (array['late_payment_on_cancelled_order', 'double_payment', 'amount_mismatch', 'payment_uncertain', 'payment_reversed']));
alter table public.customer_refunds drop constraint if exists customer_refunds_manual_method_check;
alter table public.customer_refunds add constraint customer_refunds_manual_method_check check (manual_method is null or manual_method = any (array['orange_money', 'wave', 'especes', 'virement', 'autre', 'carte_bictorys']));
-- refund_after_paid recopie ce moyen dans la part annulée : même valeur acceptée.
alter table public.order_shop_cancellations drop constraint if exists order_shop_cancellations_refund_method_check;
alter table public.order_shop_cancellations add constraint order_shop_cancellations_refund_method_check check (refund_method is null or refund_method = any (array['orange_money', 'wave', 'virement', 'autre', 'carte_bictorys']));

-- Frais réellement prélevés par Bictorys (merchantFees du webhook), pour le suivi.
alter table public.payment_transactions add column if not exists provider_fee integer;

-- 2. Réglages carte ----------------------------------------------------------------------------------------
create table if not exists public.card_payment_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  fee_percent numeric(5,2) check (fee_percent is null or (fee_percent >= 0 and fee_percent <= 20)),
  fee_fixed_fcfa integer check (fee_fixed_fcfa is null or (fee_fixed_fcfa >= 0 and fee_fixed_fcfa <= 100000)),
  api_configured boolean not null default false,
  api_ready boolean not null default false,
  api_environment text check (api_environment is null or api_environment in ('test', 'live')),
  api_refund boolean not null default false,
  api_error text,
  api_checked_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.card_payment_settings (id) values (true) on conflict (id) do nothing;
alter table public.card_payment_settings enable row level security;
drop policy if exists card_payment_settings_admin_select on public.card_payment_settings;
create policy card_payment_settings_admin_select on public.card_payment_settings for select to authenticated
  using (exists (select 1 from public.admins a where a.user_id = (select auth.uid())));
revoke all on public.card_payment_settings from anon, authenticated;
grant select on public.card_payment_settings to authenticated;

-- Carte proposée : API prête et vérifiée depuis moins d'une heure, ET (interrupteur allumé OU compte testeur).
create or replace function ezial_private.card_payment_open(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.api_ready and s.api_checked_at > now() - interval '1 hour'
                          and (s.enabled or ezial_private.is_payment_tester(p_user))
                     from public.card_payment_settings s where s.id), false);
$$;
revoke all on function ezial_private.card_payment_open(uuid) from public, anon, authenticated;

-- Pour le checkout : afficher ou non « Carte bancaire » au client connecté.
create or replace function public.card_payment_available()
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and ezial_private.card_payment_open((select auth.uid()));
$$;
revoke all on function public.card_payment_available() from public, anon;
grant execute on function public.card_payment_available() to authenticated;

-- 3. Commande « card » : paiement en ligne obligatoire ------------------------------------------------------
create or replace function ezial_private.trg_orders_set_card_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.payment_settings;
begin
  if new.payment_method is distinct from 'card' then return new; end if;
  if not ezial_private.card_payment_open(new.customer_id) then
    raise exception 'Le paiement par carte bancaire n''est pas disponible pour le moment. Choisissez Wave ou Orange Money.' using errcode = 'P0001';
  end if;
  select * into s from public.payment_settings where id;
  new.payment_required := true;
  new.payment_deadline := now() + make_interval(mins => coalesce(s.payment_window_minutes, 30));
  new.payment_grace_until := new.payment_deadline + make_interval(mins => coalesce(s.payment_grace_minutes, 15));
  return new;
end; $$;
revoke all on function ezial_private.trg_orders_set_card_payment() from public, anon, authenticated;
drop trigger if exists trg_a_set_card_payment on public.orders;
create trigger trg_a_set_card_payment before insert on public.orders for each row execute function ezial_private.trg_orders_set_card_payment();

-- create_order : accepter « card » (une seule occurrence, sinon rien n'est modifié).
do $patch$
declare v_def text;
  v_old text := 'v_payment_method not in (''wave'', ''orange_money'', ''paypal'')';
  v_new text := 'v_payment_method not in (''wave'', ''orange_money'', ''paypal'', ''card'')';
begin
  v_def := pg_get_functiondef('public.create_order(jsonb)'::regprocedure);
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'create_order a changé : repère introuvable (exactement une fois). Rien n''a été modifié.';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

-- 4. Tentative de paiement carte ----------------------------------------------------------------------------
create or replace function public.payments_create_card_transaction(p_order_id uuid, p_user_id uuid)
returns public.payment_transactions language plpgsql security definer set search_path = '' as $$
declare o public.orders; t public.payment_transactions;
begin
  if not ezial_private.card_payment_open(p_user_id) then
    raise exception 'Le paiement par carte bancaire n''est pas disponible pour le moment.' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null or o.customer_id is distinct from p_user_id then raise exception 'Commande introuvable.' using errcode = 'P0001'; end if;
  if o.status = 'cancelled' then raise exception 'Cette commande est annulée.' using errcode = 'P0001'; end if;
  if o.payment_status = 'paid' then raise exception 'Cette commande est déjà payée.' using errcode = 'P0001'; end if;
  if o.payment_method is distinct from 'card' or not o.payment_required then
    raise exception 'Cette commande ne se paie pas par carte bancaire.' using errcode = 'P0001';
  end if;
  if coalesce(o.total_amount, 0) < 100 then raise exception 'Montant de commande invalide.' using errcode = 'P0001'; end if;
  if o.payment_deadline - now() < interval '60 seconds' then raise exception 'Le délai de paiement est dépassé.' using errcode = 'P0001'; end if;

  -- Page déjà ouverte et encore valable : réutilisée (jamais deux pages de paiement ouvertes).
  select * into t from public.payment_transactions
   where order_id = o.id and provider = 'card' and status = 'pending' and provider_reference is not null and checkout_url is not null
     and amount = o.total_amount and (expires_at is null or expires_at > now())
   order by created_at desc limit 1;
  if t.id is not null then return t; end if;

  -- Essai interrompu avant la réponse de Bictorys : clos (un paiement tardif reste reconnu par son webhook).
  update public.payment_transactions set status = 'cancelled', failure_reason = 'tentative interrompue', updated_at = now()
   where order_id = o.id and provider = 'card' and status = 'initiated';
  -- Ancienne page encore ouverte chez Bictorys : remplacée mais vérifiée jusqu'à sa clôture.
  update public.payment_transactions set status = 'superseded', superseded_at = now(), failure_reason = 'remplacée par une nouvelle tentative', updated_at = now()
   where order_id = o.id and provider = 'card' and status = 'pending';

  insert into public.payment_transactions (order_id, provider, amount, idempotency_key)
  values (o.id, 'card', o.total_amount, 'card_' || replace(gen_random_uuid()::text, '-', ''))
  returning * into t;
  perform ezial_private.audit('service', 'payment_initiated', 'payment_transaction', t.id, jsonb_build_object('order_id', o.id, 'provider', 'card', 'amount', t.amount));
  return t;
end; $$;

-- 5. Statut constaté chez Bictorys --------------------------------------------------------------------------
create or replace function public.payments_record_card_verification(
  p_transaction_id uuid, p_status text, p_amount integer, p_currency text, p_bictorys_id text, p_merchant_fees integer, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare t public.payment_transactions; o public.orders; v_amount integer := p_amount; v_currency text := p_currency; v_res text; v_ref text;
begin
  if p_status not in ('confirmed', 'pending', 'failed', 'cancelled', 'reversed', 'not_found', 'unknown') then raise exception 'Statut invalide.'; end if;
  select * into t from public.payment_transactions where id = p_transaction_id for update;
  if t.id is null or t.provider <> 'card' then return 'not_found'; end if;
  select * into o from public.orders where id = t.order_id;
  v_ref := coalesce(p_bictorys_id, t.provider_reference);

  -- Autre paiement Bictorys portant la référence de cette tentative.
  if p_bictorys_id is not null and t.provider_reference is not null and p_bictorys_id <> t.provider_reference then
    if p_status <> 'confirmed' then return 'ignored_other_charge'; end if;
    if t.status in ('confirmed', 'duplicate') then
      insert into public.payment_anomalies (order_id, transaction_id, kind, details)
      values (t.order_id, t.id, 'double_payment', jsonb_build_object('order_number', o.order_number, 'provider', 'card', 'amount', coalesce(p_amount, t.amount), 'bictorys_transaction', p_bictorys_id))
      on conflict do nothing;
      perform ezial_private.emit_event('finance.anomaly', t.id, 'double_payment', jsonb_build_object('reason', 'Deuxième paiement carte réussi pour la même tentative : remboursement à prévoir.'));
      return 'double_payment_other_charge';
    end if;
  end if;

  update public.payment_transactions
     set last_checked_at = now(), check_count = check_count + 1,
         verified_status = case p_status when 'reversed' then 'failed' else p_status end,
         provider_transaction_id = coalesce(provider_transaction_id, p_bictorys_id),
         provider_fee = coalesce(p_merchant_fees, provider_fee), updated_at = now()
   where id = t.id;

  if p_status = 'confirmed' then
    if v_amount is null then
      -- Montant connu seulement par un webhook authentifié (l'API de statut ne renvoie que le statut).
      select e.reported_amount, 'XOF' into v_amount, v_currency from public.payment_events e
       where e.provider = 'card' and e.capability = 'collection' and e.provider_reference = v_ref and e.signature_valid
         and lower(coalesce(e.reported_status, '')) in ('succeeded', 'authorized') and e.reported_amount is not null
       order by e.received_at desc limit 1;
      if v_amount is null then return 'confirmed_amount_unknown'; end if;
    end if;
    if v_currency is distinct from 'XOF' then
      insert into public.payment_anomalies (order_id, transaction_id, kind, details)
      values (t.order_id, t.id, 'amount_mismatch', jsonb_build_object('order_number', o.order_number, 'provider', 'card', 'expected', t.amount, 'confirmed', v_amount, 'currency', v_currency))
      on conflict do nothing;
      perform ezial_private.emit_event('finance.anomaly', t.id, 'currency_mismatch', jsonb_build_object('reason', 'Paiement carte reçu dans une devise autre que le FCFA : commande non validée, à vérifier chez Bictorys.'));
      return 'currency_mismatch';
    end if;
    return 'confirm:' || public.payments_confirm(t.id, v_ref, v_amount);
  elsif p_status in ('failed', 'cancelled') then
    if t.status in ('confirmed', 'duplicate') then return 'already_' || t.status; end if;
    v_res := public.payments_fail(t.id, p_status, 'Statut Bictorys : ' || p_status);
    update public.payment_transactions set provider_closed_at = coalesce(provider_closed_at, now()) where id = t.id;
    return 'fail:' || v_res;
  elsif p_status = 'reversed' then
    if t.status in ('confirmed', 'duplicate') then
      insert into public.payment_anomalies (order_id, transaction_id, kind, details)
      values (t.order_id, t.id, 'payment_reversed', jsonb_build_object('order_number', o.order_number, 'provider', 'card', 'amount', t.amount, 'bictorys_transaction', v_ref))
      on conflict do nothing;
      perform ezial_private.emit_event('finance.anomaly', t.id, 'payment_reversed', jsonb_build_object('reason', 'Paiement carte annulé ou remboursé chez Bictorys après confirmation.'));
      perform ezial_private.raise_admin_alert('payment_alert', 'card_reversed:' || t.id, null, t.order_id,
        jsonb_build_object('type', 'paiement', 'provider', 'card', 'orderNumber', o.order_number, 'amount', t.amount, 'action', 'Paiement carte annulé chez Bictorys après confirmation : vérifier la commande'));
      return 'reversed_after_payment';
    end if;
    v_res := public.payments_fail(t.id, 'failed', 'Statut Bictorys : reversed');
    update public.payment_transactions set provider_closed_at = coalesce(provider_closed_at, now()) where id = t.id;
    return 'fail:' || v_res;
  end if;

  -- pending / unknown / not_found : page abandonnée close 2 h après la fin du délai de paiement.
  if now() > coalesce(t.expires_at, t.created_at + interval '1 hour') + interval '2 hours' then
    if t.status in ('initiated', 'pending', 'superseded') then
      perform public.payments_fail(t.id, 'expired', 'Paiement carte abandonné');
    end if;
    update public.payment_transactions set provider_closed_at = coalesce(provider_closed_at, now()) where id = t.id;
    return 'closed_abandoned';
  end if;
  return 'waiting';
end; $$;

-- Tentatives à vérifier ponctuellement (jamais en boucle : intervalle croissant, 3 min après création au plus tôt).
create or replace function public.payments_card_candidates(p_limit integer default 10)
returns table(transaction_id uuid, reference text)
language sql stable security definer set search_path = '' as $$
  select t.id, t.provider_reference from public.payment_transactions t
   where t.provider = 'card' and t.provider_reference is not null and t.provider_closed_at is null
     and t.status in ('initiated', 'pending', 'superseded', 'expired')
     and t.created_at > now() - interval '72 hours' and t.created_at < now() - interval '3 minutes'
     and (t.last_checked_at is null or t.last_checked_at < now() - least(interval '2 minutes' * power(2, least(t.check_count, 6)), interval '1 hour'))
   order by t.last_checked_at nulls first, t.created_at
   limit greatest(1, least(coalesce(p_limit, 10), 20));
$$;

create or replace function public.card_payments_record_api_status(p_configured boolean, p_ready boolean, p_environment text, p_refund boolean, p_error text)
returns void language sql security definer set search_path = '' as $$
  update public.card_payment_settings
     set api_configured = coalesce(p_configured, false), api_ready = coalesce(p_ready, false),
         api_environment = case when p_environment in ('test', 'live') then p_environment end,
         api_refund = coalesce(p_refund, false), api_error = left(p_error, 300), api_checked_at = now()
   where id;
$$;

-- 6. Remboursement par l'API Bictorys (n'est utilisé que si l'API de remboursement est activée) -----------
create or replace function public.admin_card_refund_prepare(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds; o public.orders; t public.payment_transactions;
begin
  perform ezial_private.assert_admin();
  select * into r from public.customer_refunds where id = p_id for update;
  if r.id is null or r.status not in ('pending_authorization', 'failed') then raise exception 'Remboursement introuvable, déjà fait ou en cours.' using errcode = 'P0001'; end if;
  select * into o from public.orders where id = r.order_id;
  if o.payment_method is distinct from 'card' then raise exception 'Cette commande n''a pas été payée par carte.' using errcode = 'P0001'; end if;
  select * into t from public.payment_transactions where order_id = o.id and provider = 'card' and status = 'confirmed' order by confirmed_at desc limit 1;
  if t.id is null or t.provider_reference is null then raise exception 'Paiement carte confirmé introuvable.' using errcode = 'P0001'; end if;
  -- L'API ne rembourse que la totalité : un remboursement partiel se fait depuis le dashboard Bictorys.
  if r.amount <> t.amount or exists (select 1 from public.customer_refunds x where x.order_id = o.id and x.id <> r.id and x.status in ('processing', 'uncertain', 'paid')) then
    raise exception 'Remboursement partiel : à faire depuis le dashboard Bictorys, puis à enregistrer à la main.' using errcode = 'P0001';
  end if;
  update public.customer_refunds set status = 'processing', attempts = attempts + 1, sent_at = now(), locked_until = now() + interval '10 minutes' where id = r.id;
  perform ezial_private.refund_event(r.id, 'card_refund_sent', (select auth.uid()), jsonb_build_object('amount', r.amount));
  return jsonb_build_object('refundId', r.id, 'bictorysTransactionId', t.provider_reference, 'amount', r.amount);
end; $$;

create or replace function public.card_refund_complete(p_id uuid, p_outcome text, p_admin uuid, p_error text)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.customer_refunds; v_ref text;
begin
  if p_outcome not in ('accepted', 'rejected', 'uncertain') then raise exception 'Résultat invalide.'; end if;
  select * into r from public.customer_refunds where id = p_id for update;
  if r.id is null or r.status <> 'processing' then return 'ignored'; end if;
  if p_outcome = 'accepted' then
    select provider_reference into v_ref from public.payment_transactions where order_id = r.order_id and provider = 'card' and status = 'confirmed' order by confirmed_at desc limit 1;
    update public.customer_refunds set status = 'paid', paid_at = now(), paid_by = p_admin, manual_method = 'carte_bictorys',
           manual_reference = left('Bictorys ' || coalesce(v_ref, ''), 120), failure_reason = null, locked_until = null where id = r.id;
    perform ezial_private.refund_event(r.id, 'paid_card_api', p_admin, '{}'::jsonb);
    update public.admin_alerts set status = 'resolved', resolved_at = now(), resolved_by = p_admin
     where order_id = r.order_id and kind = 'payment_alert' and status = 'open' and payload->>'type' = 'remboursement';
    perform ezial_private.refund_after_paid(r.id);
    return 'paid';
  elsif p_outcome = 'uncertain' then
    update public.customer_refunds set status = 'uncertain', failure_reason = left(p_error, 300), locked_until = null where id = r.id;
    perform ezial_private.refund_event(r.id, 'card_refund_uncertain', p_admin, jsonb_build_object('error', left(p_error, 300)));
    return 'uncertain';
  end if;
  update public.customer_refunds set status = 'pending_authorization', failure_reason = left(p_error, 300), locked_until = null where id = r.id;
  perform ezial_private.refund_event(r.id, 'card_refund_rejected', p_admin, jsonb_build_object('error', left(p_error, 300)));
  return 'rejected';
end; $$;

-- Remboursement fait depuis le dashboard Bictorys : nouveau moyen « carte_bictorys » pour l'enregistrement manuel.
do $patch$
declare v_def text;
  v_old text := 'p_method not in (''orange_money'', ''wave'', ''especes'', ''virement'', ''autre'')';
  v_new text := 'p_method not in (''orange_money'', ''wave'', ''especes'', ''virement'', ''autre'', ''carte_bictorys'')';
begin
  v_def := pg_get_functiondef('public.admin_record_manual_refund(uuid,text,text)'::regprocedure);
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'admin_record_manual_refund a changé : repère introuvable (exactement une fois). Rien n''a été modifié.';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

-- 7. Ezial Admin -----------------------------------------------------------------------------------------------
create or replace function public.admin_card_payment_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.card_payment_settings;
begin
  perform ezial_private.assert_admin();
  select * into s from public.card_payment_settings where id;
  return jsonb_build_object(
    'enabled', s.enabled, 'feePercent', s.fee_percent, 'feeFixed', s.fee_fixed_fcfa,
    'apiConfigured', s.api_configured, 'apiReady', s.api_ready, 'apiEnvironment', s.api_environment, 'apiRefund', s.api_refund,
    'apiError', s.api_error, 'apiCheckedAt', s.api_checked_at, 'updatedAt', s.updated_at,
    'stats', (select jsonb_build_object(
        'confirmedCount', count(*) filter (where t.status = 'confirmed'),
        'confirmedAmount', coalesce(sum(t.amount) filter (where t.status = 'confirmed'), 0),
        'pendingCount', count(*) filter (where t.status in ('initiated', 'pending')),
        'failedCount', count(*) filter (where t.status in ('failed', 'cancelled', 'expired')),
        'actualFees', coalesce(sum(t.provider_fee) filter (where t.status = 'confirmed'), 0))
      from public.payment_transactions t where t.provider = 'card' and t.created_at > now() - interval '30 days'),
    'transactions', coalesce((select jsonb_agg(x order by x->>'createdAt' desc) from (
        select jsonb_build_object('id', t.id, 'orderId', t.order_id, 'orderNumber', o.order_number, 'amount', t.amount, 'status', t.status,
               'verifiedStatus', t.verified_status, 'bictorysId', t.provider_reference, 'fee', t.provider_fee,
               'failureReason', t.failure_reason, 'createdAt', t.created_at, 'confirmedAt', t.confirmed_at) as x
          from public.payment_transactions t left join public.orders o on o.id = t.order_id
         where t.provider = 'card' order by t.created_at desc limit 100) q), '[]'::jsonb));
end; $$;

create or replace function public.admin_set_card_payment(p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.card_payment_settings;
begin
  perform ezial_private.assert_admin();
  select * into s from public.card_payment_settings where id for update;
  if coalesce(p_enabled, false) and not (s.api_ready and s.api_environment = 'live' and s.api_checked_at > now() - interval '1 hour') then
    raise exception 'Activation impossible : les identifiants Bictorys de production ne sont pas configurés ou pas encore vérifiés.' using errcode = 'P0001';
  end if;
  update public.card_payment_settings set enabled = coalesce(p_enabled, false), updated_at = now(), updated_by = (select auth.uid()) where id;
  perform ezial_private.audit('admin', case when p_enabled then 'card_payment_enabled' else 'card_payment_disabled' end, 'card_payment_settings', null, '{}'::jsonb);
end; $$;

create or replace function public.admin_set_card_fees(p_percent numeric, p_fixed integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform ezial_private.assert_admin();
  if p_percent is not null and (p_percent < 0 or p_percent > 20) then raise exception 'Pourcentage invalide (0 à 20 %%).' using errcode = 'P0001'; end if;
  if p_fixed is not null and (p_fixed < 0 or p_fixed > 100000) then raise exception 'Montant fixe invalide.' using errcode = 'P0001'; end if;
  update public.card_payment_settings set fee_percent = p_percent, fee_fixed_fcfa = p_fixed, updated_at = now(), updated_by = (select auth.uid()) where id;
  perform ezial_private.audit('admin', 'card_fees_updated', 'card_payment_settings', null, jsonb_build_object('percent', p_percent, 'fixed', p_fixed));
end; $$;

-- 8. Droits ------------------------------------------------------------------------------------------------------
revoke all on function public.payments_create_card_transaction(uuid, uuid) from public, anon, authenticated;
revoke all on function public.payments_record_card_verification(uuid, text, integer, text, text, integer, text) from public, anon, authenticated;
revoke all on function public.payments_card_candidates(integer) from public, anon, authenticated;
revoke all on function public.card_payments_record_api_status(boolean, boolean, text, boolean, text) from public, anon, authenticated;
revoke all on function public.card_refund_complete(uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function public.payments_create_card_transaction(uuid, uuid) to service_role;
grant execute on function public.payments_record_card_verification(uuid, text, integer, text, text, integer, text) to service_role;
grant execute on function public.payments_card_candidates(integer) to service_role;
grant execute on function public.card_payments_record_api_status(boolean, boolean, text, boolean, text) to service_role;
grant execute on function public.card_refund_complete(uuid, text, uuid, text) to service_role;
revoke all on function public.admin_card_refund_prepare(uuid) from public, anon;
revoke all on function public.admin_card_payment_overview() from public, anon;
revoke all on function public.admin_set_card_payment(boolean) from public, anon;
revoke all on function public.admin_set_card_fees(numeric, integer) from public, anon;
grant execute on function public.admin_card_refund_prepare(uuid) to authenticated;
grant execute on function public.admin_card_payment_overview() to authenticated;
grant execute on function public.admin_set_card_payment(boolean) to authenticated;
grant execute on function public.admin_set_card_fees(numeric, integer) to authenticated;

commit;

-- 9. Vérification ponctuelle planifiée (toutes les 5 minutes ; sans effet tant que les secrets Bictorys manquent).
select cron.unschedule('card-payments-reconcile') where exists (select 1 from cron.job where jobname = 'card-payments-reconcile');
select cron.schedule('card-payments-reconcile', '*/5 * * * *', $cron$
  select net.http_post(
    url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/card-payments/reconcile',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
$cron$);

-- Contrôles (chaque ligne « ok » à true) :
select 'carte éteinte' as controle, not enabled as ok from public.card_payment_settings
union all select 'create_order accepte card', position('''card''' in pg_get_functiondef('public.create_order(jsonb)'::regprocedure)) > 0
union all select 'déclencheur carte', exists (select 1 from pg_trigger where tgname = 'trg_a_set_card_payment')
union all select 'remboursement manuel carte', position('carte_bictorys' in pg_get_functiondef('public.admin_record_manual_refund(uuid,text,text)'::regprocedure)) > 0
union all select 'tâche planifiée', exists (select 1 from cron.job where jobname = 'card-payments-reconcile')
union all select 'anon sans accès', not has_function_privilege('anon', 'public.payments_record_card_verification(uuid,text,integer,text,text,integer,text)', 'execute');

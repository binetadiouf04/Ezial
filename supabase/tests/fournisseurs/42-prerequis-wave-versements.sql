-- Banc : objets de production (16 déc. 2026) absents du schéma simplifié, nécessaires à wave-2-versements.sql.
-- Définitions copiées de la production (pg_get_functiondef), sans modification.
create table if not exists public.payment_provider_status (
  provider text not null, capability text not null, configured boolean not null default false, ready boolean not null default false,
  last_balance integer, last_checked_at timestamptz, last_error text, primary key (provider, capability));
insert into public.payment_provider_status (provider, capability) values ('wave', 'collection'), ('wave', 'disbursement') on conflict do nothing;

-- Production : notify_admins à 7 arguments (le banc n'a que la version à 4 arguments).
create or replace function public.notify_admins(p_type text, p_message text, p_url text, p_order_id uuid, p_claim_id uuid, p_mission_id uuid, p_shop_id uuid)
 returns void language sql security definer set search_path to '' as $$ select public.notify_admins(p_type, p_message, p_url, p_order_id) $$;

CREATE OR REPLACE FUNCTION ezial_private.normalize_wallet_phone(p_raw text)
 RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO ''
AS $function$
declare v text;
begin
  v := regexp_replace(coalesce(p_raw, ''), '[\s.\-()/]', '', 'g');
  if v ~ '^00221' then v := '+' || substr(v, 3); end if;
  if v ~ '^221\d{9}$' then v := '+' || v; end if;
  if v ~ '^7\d{8}$' then v := '+221' || v; end if;
  return case when v ~ '^\+2217\d{8}$' then v else null end;
end;
$function$;

CREATE OR REPLACE FUNCTION public.payouts_to_reconcile(p_limit integer DEFAULT 20)
 RETURNS SETOF seller_payouts LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select * from public.seller_payouts where status = 'unknown' or (status = 'processing' and updated_at < now() - interval '10 minutes')
   order by updated_at limit greatest(1, least(coalesce(p_limit, 20), 50));
$function$;

CREATE OR REPLACE FUNCTION public.payouts_claim_batch(p_limit integer DEFAULT 10)
 RETURNS SETOF seller_payouts LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  with due as (
    select p.id from public.seller_payouts p, public.payment_settings s
     where s.id and s.payouts_enabled and p.status in ('scheduled', 'blocked') and p.next_attempt_at <= now()
       and exists (select 1 from public.seller_payout_methods pm where pm.id = p.payout_method_id and pm.status = 'approved')
       and not exists (select 1 from public.seller_payout_methods pend where pend.shop_id = p.shop_id and pend.provider = p.provider and pend.status = 'pending_review')
     order by p.created_at limit greatest(1, least(coalesce(p_limit, 10), 50))
     for update of p skip locked
  )
  update public.seller_payouts p set status = 'processing', attempts = p.attempts + 1, updated_at = now(), sent_at = coalesce(p.sent_at, now())
    from due where p.id = due.id
  returning p.*;
$function$;

CREATE OR REPLACE FUNCTION public.payouts_record_result(p_payout_id uuid, p_outcome text, p_provider_reference text DEFAULT NULL::text, p_error text DEFAULT NULL::text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare p public.seller_payouts; v_owner uuid;
begin
  if p_outcome not in ('succeeded', 'failed', 'unknown', 'blocked', 'retry') then raise exception 'Résultat invalide.'; end if;
  select * into p from public.seller_payouts where id = p_payout_id for update;
  if p.id is null then return 'not_found'; end if;
  if p.status in ('succeeded', 'failed', 'cancelled') then return p.status; end if;   -- résultat définitif déjà enregistré

  if p_outcome = 'succeeded' then
    update public.seller_payouts set status = 'succeeded', completed_at = now(), updated_at = now(),
      provider_reference = coalesce(p_provider_reference, provider_reference), last_error = null where id = p.id;
    update public.seller_transactions set status = 'paid' where payout_id = p.id and type = 'sale';
    insert into public.seller_transactions (shop_id, type, gross_amount, commission_amount, net_amount, status, payout_id)
    values (p.shop_id, 'payout', 0, 0, p.amount, 'paid', p.id);
    perform ezial_private.audit('service', 'payout_succeeded', 'seller_payout', p.id, jsonb_build_object('amount', p.amount, 'provider', p.provider));
    perform ezial_private.emit_event('payout.completed', p.id, null, jsonb_build_object('shop_id', p.shop_id, 'amount', p.amount));
    select owner_id into v_owner from public.shops where id = p.shop_id;
    perform public.notify_user(v_owner, 'payout_completed', 'Versement effectué',
      'Un versement de ' || p.amount || ' FCFA a été envoyé sur votre compte ' || case p.provider when 'wave' then 'Wave' else 'Orange Money' end || '.',
      '/pro/seller/finances', null, null, null, p.shop_id);
    return 'succeeded';
  elsif p_outcome = 'failed' then
    update public.seller_payouts set status = 'failed', completed_at = now(), updated_at = now(), last_error = left(p_error, 500),
      provider_reference = coalesce(p_provider_reference, provider_reference) where id = p.id;
    update public.seller_transactions set payout_id = null where payout_id = p.id and type = 'sale' and status = 'available';
    perform ezial_private.audit('service', 'payout_failed', 'seller_payout', p.id, jsonb_build_object('error', left(p_error, 300)));
    perform ezial_private.emit_event('payout.failed', p.id, null, jsonb_build_object('shop_id', p.shop_id, 'error', left(p_error, 300)));
    perform public.notify_admins('payout_failed', 'Versement échoué pour une boutique : ' || coalesce(left(p_error, 120), 'erreur inconnue'), '/pro/admin/paiements', null, null, null, p.shop_id);
    return 'failed';
  elsif p_outcome = 'unknown' then
    update public.seller_payouts set status = 'unknown', updated_at = now(), last_error = left(p_error, 500),
      provider_reference = coalesce(p_provider_reference, provider_reference) where id = p.id;
    perform ezial_private.audit('service', 'payout_unknown', 'seller_payout', p.id, jsonb_build_object('error', left(p_error, 300)));
    return 'unknown';
  elsif p_outcome = 'blocked' then
    update public.seller_payouts set status = 'blocked', block_reason = left(p_error, 300), next_attempt_at = now() + interval '1 hour', updated_at = now() where id = p.id;
    perform ezial_private.audit('service', 'payout_blocked', 'seller_payout', p.id, jsonb_build_object('reason', left(p_error, 300)));
    perform public.notify_admins('payout_blocked', 'Versement en attente : ' || coalesce(left(p_error, 120), 'fonds insuffisants'), '/pro/admin/paiements', null, null, null, p.shop_id);
    return 'blocked';
  else
    update public.seller_payouts set status = 'scheduled', next_attempt_at = now() + interval '15 minutes', last_error = left(p_error, 500), updated_at = now() where id = p.id;
    return 'scheduled';
  end if;
end;
$function$;

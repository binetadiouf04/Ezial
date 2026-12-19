-- Retraits des livreurs en Orange Money : envoi AUTOMATIQUE (jusqu'ici seul Wave l'était).
-- Deux variantes à moyen choisi : driver_withdrawals_claim(p_limit, p_provider) et
-- driver_withdrawals_to_reconcile(p_limit, p_provider). Les versions à un argument restent (Wave), donc rien ne change
-- pour la fonction déjà en ligne. Mêmes garanties : réservation 'processing', jamais de nouvel envoi tant qu'un
-- retrait est incertain, interrupteur driver_withdrawals_enabled, numéro approuvé, pas de changement de numéro en attente.
-- Idempotent (repère « driver-om-auto »). Retour : livreurs-retrait-om-auto-retour.sql.
begin;
create or replace function public.driver_withdrawals_claim(p_limit integer, p_provider text)
returns setof public.driver_withdrawals language sql security definer set search_path = '' as $$
  /* driver-om-auto */
  with due as (
    select w.id from public.driver_withdrawals w, public.payment_settings s
     where s.id and s.driver_withdrawals_enabled
       and p_provider in ('wave', 'orange_money')
       and w.status = 'requested' and w.provider = p_provider and w.next_attempt_at <= now()
       and exists (select 1 from public.driver_payout_methods m where m.id = w.payout_method_id and m.status = 'approved' and m.provider = w.provider)
       and not exists (select 1 from public.driver_payout_methods p where p.driver_id = w.driver_id and p.status = 'pending_review')
     order by w.created_at limit greatest(1, least(coalesce(p_limit, 10), 50)) for update of w skip locked)
  update public.driver_withdrawals w set status = 'processing', attempts = w.attempts + 1, sent_at = coalesce(w.sent_at, now()), updated_at = now()
    from due where w.id = due.id returning w.*;
$$;
revoke all on function public.driver_withdrawals_claim(integer, text) from public, anon, authenticated;
grant execute on function public.driver_withdrawals_claim(integer, text) to service_role;

create or replace function public.driver_withdrawals_to_reconcile(p_limit integer, p_provider text)
returns setof public.driver_withdrawals language sql stable security definer set search_path = '' as $$
  /* driver-om-auto */
  select * from public.driver_withdrawals
   where provider = p_provider and (status = 'unknown' or (status = 'processing' and updated_at < now() - interval '10 minutes'))
   order by updated_at limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke all on function public.driver_withdrawals_to_reconcile(integer, text) from public, anon, authenticated;
grant execute on function public.driver_withdrawals_to_reconcile(integer, text) to service_role;
commit;

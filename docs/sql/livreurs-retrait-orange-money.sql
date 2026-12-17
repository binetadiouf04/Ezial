-- Retrait des livreurs : Wave OU Orange Money, au choix du livreur (17 déc. 2026).
-- Avant : numéro Wave seulement. Après :
--   * le livreur enregistre un numéro Wave ou Orange Money (un seul compte validé à la fois, comme avant) ;
--   * sa demande de retrait garde le moyen choisi (driver_withdrawals.provider) et est plafonnée à son solde, comme avant
--     (verrou, un seul retrait ouvert, montant figé) ;
--   * l'envoi AUTOMATIQUE ne concerne que Wave (driver_withdrawals_claim ignore les retraits Orange Money) : un retrait
--     Orange Money reste « demandé » et l'administration est prévenue, elle le règle à la main (« Marquer payé », avec la référence) ;
--   * la liste de l'administration (admin_wave_operations) indique le moyen et le numéro du livreur.
-- Idempotent (repère « driver-om »). Retour : livreurs-retrait-orange-money-retour.sql.
begin;
alter table public.driver_payout_methods drop constraint if exists driver_payout_methods_provider_check;
alter table public.driver_payout_methods add constraint driver_payout_methods_provider_check check (provider in ('wave', 'orange_money'));
alter table public.driver_withdrawals drop constraint if exists driver_withdrawals_provider_check;
alter table public.driver_withdrawals add constraint driver_withdrawals_provider_check check (provider in ('wave', 'orange_money'));

-- Choix du moyen à l'enregistrement du numéro (l'ancien appel à un seul argument reste valable : Wave).
drop function if exists public.driver_submit_payout_method(text);
create or replace function public.driver_submit_payout_method(p_phone text, p_provider text default 'wave') returns text language plpgsql security definer set search_path = '' as $$
declare v uuid := ezial_private.assert_driver(); v_phone text := ezial_private.normalize_wallet_phone(p_phone); v_cur public.driver_payout_methods; /* driver-om */
  v_label text := case p_provider when 'orange_money' then 'Orange Money' else 'Wave' end;
begin
  if p_provider is null or p_provider not in ('wave', 'orange_money') then raise exception 'Choisissez Wave ou Orange Money.' using errcode = 'P0001'; end if;
  if v_phone is null then raise exception 'Numéro % invalide (exemple : 77 123 45 67).', v_label using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('driver-payout-method:' || v, 0));
  select * into v_cur from public.driver_payout_methods where driver_id = v and status = 'approved';
  if v_cur.id is not null and v_cur.phone = v_phone and v_cur.provider = p_provider then
    update public.driver_payout_methods set status = 'superseded', reviewed_at = now(), review_note = 'annulé : numéro identique' where driver_id = v and status = 'pending_review';
    return 'approved';
  end if;
  update public.driver_payout_methods set status = 'superseded', reviewed_at = now(), review_note = 'remplacé par une nouvelle demande' where driver_id = v and status = 'pending_review';
  if v_cur.id is null then
    insert into public.driver_payout_methods (driver_id, provider, phone, status, reviewed_at, review_note) values (v, p_provider, v_phone, 'approved', now(), 'premier numéro');
    perform ezial_private.audit('driver', 'driver_payout_method_set', 'profile', v, jsonb_build_object('provider', p_provider));
    return 'approved';
  end if;
  insert into public.driver_payout_methods (driver_id, provider, phone) values (v, p_provider, v_phone);
  perform ezial_private.audit('driver', 'driver_payout_method_change_requested', 'profile', v, jsonb_build_object('provider', p_provider));
  perform public.notify_admins('driver_payout_method', 'Un livreur demande à changer son numéro de retrait (' || v_label || ').', '/pro/admin/paiements', null, null, null, null);
  return 'pending_review';
end $$;
revoke all on function public.driver_submit_payout_method(text, text) from public, anon;
grant execute on function public.driver_submit_payout_method(text, text) to authenticated;

create or replace function pg_temp.dom_patch(p_sig text, p_pairs text[]) returns void language plpgsql as $f$
declare v_def text; i integer; n integer;
begin
  v_def := replace(pg_get_functiondef(p_sig::regprocedure), E'\r', '');
  if position('driver-om' in v_def) > 0 then return; end if;
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    n := (length(v_def) - length(replace(v_def, p_pairs[2*i-1], ''))) / length(p_pairs[2*i-1]);
    if n <> 1 then raise exception '% a changé : repère % introuvable (% occurrence(s)). Rien n''a été modifié.', p_sig, i, n; end if;
    v_def := replace(v_def, p_pairs[2*i-1], p_pairs[2*i]);
  end loop;
  execute v_def;
end $f$;

select pg_temp.dom_patch('public.driver_request_withdrawal(integer,boolean,uuid)', array[
  $a$raise exception 'Ajoutez d''abord votre numéro Wave.' using errcode = 'P0001';$a$,
  $b$raise exception 'Ajoutez d''abord votre numéro Wave ou Orange Money.' using errcode = 'P0001'; /* driver-om */$b$,
  $a$insert into public.driver_withdrawals (driver_id, payout_method_id, recipient_phone, amount, idempotency_key)$a$,
  $b$insert into public.driver_withdrawals (driver_id, payout_method_id, provider, recipient_phone, amount, idempotency_key)$b$,
  $a$values (v, m.id, m.phone, v_amount, v_key)$a$,
  $b$values (v, m.id, m.provider, m.phone, v_amount, v_key)$b$,
  $a$if coalesce(s.driver_withdrawals_enabled, false) then perform ezial_private.kick_payouts_dispatch();$a$,
  $b$if coalesce(s.driver_withdrawals_enabled, false) and m.provider = 'wave' then perform ezial_private.kick_payouts_dispatch();$b$]);

select pg_temp.dom_patch('public.driver_withdrawals_claim(integer)', array[
  $a$and w.status = 'requested' and w.next_attempt_at <= now()$a$,
  $b$and w.status = 'requested' and w.provider = 'wave' /* driver-om */ and w.next_attempt_at <= now()$b$]);

select pg_temp.dom_patch('public.admin_wave_operations(text,text,text,timestamptz,timestamptz,integer)', array[
  $a$btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), w.last_error$a$,
  $b$btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')) || ' · ' || case w.provider when 'orange_money' then 'Orange Money' else 'Wave' end || ' ' || w.recipient_phone /* driver-om */, w.last_error$b$]);
commit;

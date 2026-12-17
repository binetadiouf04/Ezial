-- Retour arrière de livreurs-retrait-orange-money.sql : retraits livreurs Wave seulement (refusé s'il existe un numéro ou un retrait Orange Money). Idempotent.
begin;
do $chk$ begin
  if exists (select 1 from public.driver_payout_methods where provider <> 'wave') or exists (select 1 from public.driver_withdrawals where provider <> 'wave') then
    raise exception 'Retour arrière refusé : des numéros ou des retraits Orange Money existent. Rien n''a été modifié.';
  end if;
end $chk$;
create or replace function pg_temp.dom_unpatch(p_sig text, p_pairs text[]) returns void language plpgsql as $f$
declare v_def text; i integer; n integer;
begin
  v_def := replace(pg_get_functiondef(p_sig::regprocedure), E'\r', '');
  if position('driver-om' in v_def) = 0 then return; end if;
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    n := (length(v_def) - length(replace(v_def, p_pairs[2*i-1], ''))) / length(p_pairs[2*i-1]);
    if n <> 1 then raise exception '% : repère % introuvable (% occurrence(s)). Rien n''a été modifié.', p_sig, i, n; end if;
    v_def := replace(v_def, p_pairs[2*i-1], p_pairs[2*i]);
  end loop;
  execute v_def;
end $f$;

select pg_temp.dom_unpatch('public.driver_request_withdrawal(integer,boolean,uuid)', array[
  $x$raise exception 'Ajoutez d''abord votre numéro Wave ou Orange Money.' using errcode = 'P0001'; /* driver-om */$x$,
  $x$raise exception 'Ajoutez d''abord votre numéro Wave.' using errcode = 'P0001';$x$,
  $x$insert into public.driver_withdrawals (driver_id, payout_method_id, provider, recipient_phone, amount, idempotency_key)$x$,
  $x$insert into public.driver_withdrawals (driver_id, payout_method_id, recipient_phone, amount, idempotency_key)$x$,
  $x$values (v, m.id, m.provider, m.phone, v_amount, v_key)$x$,
  $x$values (v, m.id, m.phone, v_amount, v_key)$x$,
  $x$if coalesce(s.driver_withdrawals_enabled, false) and m.provider = 'wave' then perform ezial_private.kick_payouts_dispatch();$x$,
  $x$if coalesce(s.driver_withdrawals_enabled, false) then perform ezial_private.kick_payouts_dispatch();$x$]);
select pg_temp.dom_unpatch('public.driver_withdrawals_claim(integer)', array[
  $x$and w.status = 'requested' and w.provider = 'wave' /* driver-om */ and w.next_attempt_at <= now()$x$,
  $x$and w.status = 'requested' and w.next_attempt_at <= now()$x$]);
select pg_temp.dom_unpatch('public.admin_wave_operations(text,text,text,timestamptz,timestamptz,integer)', array[
  $x$btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')) || ' · ' || case w.provider when 'orange_money' then 'Orange Money' else 'Wave' end || ' ' || w.recipient_phone /* driver-om */, w.last_error$x$,
  $x$btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), w.last_error$x$]);
drop function if exists public.driver_submit_payout_method(text, text);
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
alter table public.driver_payout_methods drop constraint if exists driver_payout_methods_provider_check;
alter table public.driver_payout_methods add constraint driver_payout_methods_provider_check check (provider = 'wave');
alter table public.driver_withdrawals drop constraint if exists driver_withdrawals_provider_check;
alter table public.driver_withdrawals add constraint driver_withdrawals_provider_check check (provider = 'wave');
commit;

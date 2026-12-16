-- Retour arrière de wave-2-versements.sql (16 déc. 2026). Idempotent, une seule transaction.
-- Refusé tant qu'un retrait livreur, un numéro de livreur ou une somme à récupérer existe (aucune donnée n'est supprimée en silence).
-- Les fonctions modifiées retrouvent leur texte d'origine (remplacement inverse) ; les versements vendeurs Wave déjà créés restent.
begin;

do $chk$
declare v_n bigint := 0; t text;
begin
  -- Requêtes dynamiques : le script reste rejouable une fois les tables supprimées.
  foreach t in array array['public.driver_withdrawals', 'public.driver_payout_methods', 'public.payout_recoveries'] loop
    if to_regclass(t) is not null then
      execute format('select count(*) from %s', t) into v_n;
      if v_n > 0 then
        raise exception 'Retour arrière refusé : des retraits livreurs, numéros ou sommes à récupérer existent.';
      end if;
    end if;
  end loop;
end $chk$;

create or replace function pg_temp.wave2_unpatch(p_sig text, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text;
begin
  if to_regprocedure(p_sig) is null then return; end if;
  v_def := pg_get_functiondef(p_sig::regprocedure);
  if position(p_new in v_def) = 0 then return; end if;
  execute replace(v_def, p_new, p_old);
end $f$;

select pg_temp.wave2_unpatch('public.payouts_prepare_due()',
  'select st.id, st.shop_id, st.order_shop_id, st.net_amount, ezial_private.payout_provider_for_sale(st.shop_id, o.id) as target',
  'select st.id, st.shop_id, st.order_shop_id, st.net_amount, st.available_at, ezial_private.payout_provider_for_sale(st.shop_id, o.id) as target');
select pg_temp.wave2_unpatch('public.payouts_prepare_due()',
  'where d.target is not null',
  'where d.target is not null and (d.target <> ''wave'' or ezial_private.wave_sale_payable(d.available_at)) and not ezial_private.shop_is_official(d.shop_id) -- wave-2-versements');
select pg_temp.wave2_unpatch('public.payouts_prepare_due()',
  'and ezial_private.payout_provider_for_sale(st.shop_id, o.id) = v.provider;',
  'and ezial_private.payout_provider_for_sale(st.shop_id, o.id) = v.provider and (v.provider <> ''wave'' or ezial_private.wave_sale_payable(st.available_at));');
select pg_temp.wave2_unpatch('public.payouts_prepare_due()',
  '''payout_os_'' || v.order_shop_id || ''_'' || v.provider || ''_'' || v_key',
  '''payout_os_'' || v.order_shop_id || ''_'' || v.provider || ''_'' || v_key || ezial_private.wave_retry_suffix(v.order_shop_id, v.provider)');
select pg_temp.wave2_unpatch('public.payouts_claim_batch(integer)',
  'and p.status in (''scheduled'', ''blocked'') and p.next_attempt_at <= now()',
  'and p.status in (''scheduled'', ''blocked'') and p.next_attempt_at <= now() and (p.provider <> ''wave'' or (s.wave_payouts_enabled and s.wave_payouts_enabled_at is not null and p.created_at >= s.wave_payouts_enabled_at))');
select pg_temp.wave2_unpatch('public.payouts_record_result(uuid,text,text,text)',
  '''Un versement de '' || p.amount || '' FCFA a été envoyé sur votre compte '' || case p.provider when ''wave'' then ''Wave'' else ''Orange Money'' end || ''.''',
  '''Votre versement de '' || ezial_private.fcfa(p.amount) || '' a été effectué avec succès.''');
select pg_temp.wave2_unpatch('ezial_private.supplier_payout_blockers(uuid)',
  'if not exists (select 1 from public.supplier_pickup_stops s where s.supplier_request_id = r.id and s.status in (''en_route'', ''picked_up'')) then',
  'if not exists (select 1 from public.supplier_pickup_stops s where s.supplier_request_id = r.id and s.status in (''en_route'', ''picked_up'')) and not ezial_private.official_part_ready(r.order_id) then');
select pg_temp.wave2_unpatch('public.supplier_payout_claim(text[],integer)',
  '(p.provider = ''wave'' and coalesce(s.wave_payouts_enabled, false))',
  '(p.provider = ''wave'' and coalesce(s.wave_payouts_enabled, false) and s.wave_payouts_enabled_at is not null and coalesce(p.authorized_at, p.created_at) >= s.wave_payouts_enabled_at)');

drop trigger if exists trg_wave_switch_dates on public.payment_settings;
drop trigger if exists trg_wave_switch_dates on public.supplier_automation_settings;
drop trigger if exists trg_wave_seller_payout_backoff on public.seller_payouts;
drop trigger if exists trg_wave_seller_payout_notify on public.seller_payouts;
drop trigger if exists trg_z_supplier_payout_at_ready on public.order_shops;
drop trigger if exists trg_z_supplier_payout_at_paid on public.orders;
drop trigger if exists trg_recovery_from_anomaly on public.ezial_events;

drop function if exists public.admin_driver_payout_methods();
drop function if exists public.admin_set_wave_payout_switches(boolean, boolean, integer, integer);
drop function if exists public.admin_wave_payout_action(text, uuid, text);
drop function if exists public.admin_wave_operations(text, text, text, timestamptz, timestamptz, integer);
drop function if exists public.admin_wave_finance(timestamptz, timestamptz);
drop function if exists public.payout_recovery_record_reversal(uuid, text, text);
drop function if exists public.payout_recoveries_to_reverse(integer);
drop function if exists public.admin_update_payout_recovery(uuid, text, text);
drop function if exists public.admin_request_payout_reversal(uuid);
drop function if exists public.admin_open_payout_recovery(text, uuid, integer, text);
drop function if exists ezial_private.trg_recovery_from_anomaly();
drop function if exists public.admin_settle_driver_withdrawal(uuid, text, text, text);
drop function if exists public.driver_withdrawal_record_result(uuid, text, text, text, integer);
drop function if exists public.driver_withdrawals_to_reconcile(integer);
drop function if exists public.driver_withdrawals_claim(integer);
drop function if exists public.driver_request_withdrawal(integer, boolean, uuid);
drop function if exists public.admin_review_driver_payout_method(uuid, boolean, text);
drop function if exists public.driver_submit_payout_method(text);
drop function if exists public.driver_wallet();
drop function if exists ezial_private.assert_driver();
drop function if exists ezial_private.driver_wallet_numbers(uuid);
drop table if exists public.payout_recoveries;
drop table if exists public.driver_withdrawals;
drop table if exists public.driver_payout_methods;
drop function if exists ezial_private.trg_supplier_payout_at_ready();
drop function if exists ezial_private.official_part_ready(uuid);
drop function if exists ezial_private.trg_wave_seller_payout_created();
drop function if exists ezial_private.wave_retry_suffix(uuid, text);
drop function if exists ezial_private.shop_is_official(uuid);
drop function if exists ezial_private.wave_sale_payable(timestamptz);
drop function if exists ezial_private.kick_payouts_dispatch();
drop function if exists ezial_private.fcfa(integer);
drop function if exists ezial_private.trg_wave_switch_dates();

alter table public.payment_settings drop constraint if exists payment_settings_driver_withdrawal_limits_check;
alter table public.payment_settings
  drop column if exists wave_payouts_enabled, drop column if exists wave_payouts_enabled_at,
  drop column if exists driver_withdrawals_enabled, drop column if exists driver_withdrawals_enabled_at,
  drop column if exists driver_withdrawal_min_fcfa, drop column if exists driver_withdrawal_max_fcfa;
alter table public.supplier_automation_settings drop column if exists wave_payouts_enabled_at, drop column if exists payout_at_ready;

commit;

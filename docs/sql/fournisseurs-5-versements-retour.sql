-- Retour arrière de fournisseurs-5-versements.sql. Refusé tant qu'un versement ou un incident existe (historique financier à conserver).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.supplier_payouts') is not null then
    execute 'select (select count(*) from public.supplier_payouts) + (select count(*) from public.supplier_incidents)' into n;
    if n > 0 then raise exception 'Retour arrière refusé : des versements ou incidents fournisseurs existent (rien n''a été modifié).'; end if;
  end if;
end $$;
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('supplier-payouts-maintenance') where exists (select 1 from cron.job where jobname = 'supplier-payouts-maintenance');
  end if;
end $$;
drop trigger if exists z_supplier_stop_en_route on public.supplier_pickup_stops;
drop function if exists ezial_private.trg_supplier_stop_en_route();
drop function if exists ezial_private.create_supplier_payout(uuid);
drop function if exists ezial_private.supplier_payout_auto_ok(uuid, text);
drop function if exists ezial_private.supplier_payout_blockers(uuid);
drop function if exists ezial_private.supplier_payout_amount(uuid);
drop function if exists ezial_private.payout_event(uuid, text, uuid, jsonb);
drop function if exists public.supplier_payout_claim(text[], integer);
drop function if exists public.supplier_payout_complete(uuid, text, text, text);
drop function if exists public.supplier_payout_to_reconcile(integer);
drop function if exists public.supplier_payout_resolve(uuid, text, text);
drop function if exists public.supplier_payouts_maintenance();
drop function if exists public.admin_authorize_supplier_payout(uuid);
drop function if exists public.admin_record_manual_supplier_payout(uuid, text, text);
drop function if exists public.admin_cancel_supplier_payout(uuid, text);
drop function if exists public.admin_set_supplier_payment_switches(boolean, boolean, boolean);
drop function if exists public.admin_supplier_payouts(text);
drop function if exists public.admin_create_supplier_incident(uuid, text, integer, text);
drop function if exists public.admin_update_supplier_incident(uuid, text, text, boolean);
drop table if exists public.supplier_incidents;
drop table if exists public.supplier_payout_events;
drop table if exists public.supplier_payouts;
drop function if exists ezial_private.trg_supplier_payouts_guard();
commit;

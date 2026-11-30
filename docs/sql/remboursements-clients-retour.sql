-- Retour arrière de remboursements-clients.sql. Refusé tant qu'un remboursement existe (historique financier à conserver).
begin;
do $$
declare n integer := 0;
begin
  if to_regclass('public.customer_refunds') is not null then
    execute 'select count(*) from public.customer_refunds' into n;
    if n > 0 then raise exception 'Retour arrière refusé : des remboursements existent (rien n''a été modifié).'; end if;
  end if;
end $$;
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('customer-refunds-maintenance') where exists (select 1 from cron.job where jobname = 'customer-refunds-maintenance');
  end if;
end $$;
drop trigger if exists z_refund_from_claim on public.order_claims;
drop trigger if exists z_refund_from_cancellation on public.order_shop_cancellations;
drop trigger if exists z_refund_legacy_done on public.order_shop_cancellations;
drop function if exists ezial_private.trg_refund_from_claim();
drop function if exists ezial_private.trg_refund_from_cancellation();
drop function if exists ezial_private.trg_refund_legacy_done();
drop function if exists ezial_private.refund_after_paid(uuid);
drop function if exists ezial_private.create_customer_refund(text, uuid, integer);
drop function if exists ezial_private.refund_auto_ok(text, integer, text);
drop function if exists ezial_private.refundable_left(uuid, uuid);
drop function if exists ezial_private.refund_event(uuid, text, uuid, jsonb);
drop function if exists public.customer_refund_claim(text[], integer);
drop function if exists public.customer_refund_complete(uuid, text, text, text);
drop function if exists public.customer_refund_to_reconcile(integer);
drop function if exists public.customer_refund_resolve(uuid, text, text);
drop function if exists public.customer_refunds_maintenance();
drop function if exists public.admin_customer_refunds(text);
drop function if exists public.admin_set_refund_recipient(uuid, text);
drop function if exists public.admin_authorize_customer_refund(uuid);
drop function if exists public.admin_record_manual_refund(uuid, text, text);
drop function if exists public.admin_cancel_customer_refund(uuid, text);
drop function if exists public.admin_create_customer_refund(text, uuid, integer);
drop function if exists public.admin_set_refund_switches(boolean, boolean, boolean, integer);
drop table if exists public.customer_refund_events;
drop table if exists public.customer_refunds;
drop table if exists public.refund_settings;
drop function if exists ezial_private.trg_customer_refunds_guard();
commit;

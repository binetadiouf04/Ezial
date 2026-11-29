-- Retour arrière de fournisseurs-3-demandes.sql. Refusé tant qu'un message, une alerte ou une demande confirmée existe (données à conserver).
begin;

do $$
declare n integer := 0;
begin
  if to_regclass('public.supplier_messages') is not null then
    execute 'select (select count(*) from public.supplier_messages) + (select count(*) from public.admin_alerts) + (select count(*) from public.supplier_requests where status <> ''to_send'')' into n;
    if n > 0 then raise exception 'Retour arrière refusé : des messages, alertes ou demandes traitées existent (rien n''a été modifié).'; end if;
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule('supplier-requests-maintenance') where exists (select 1 from cron.job where jobname = 'supplier-requests-maintenance');
  end if;
end $$;

drop trigger if exists z_supplier_request_from_line on public.order_supplier_lines;
drop function if exists ezial_private.trg_supplier_request_from_line();
drop function if exists public.supplier_requests_maintenance();
drop function if exists public.supplier_outbound_claim(integer);
drop function if exists public.supplier_outbound_context(uuid);
drop function if exists public.supplier_outbound_complete(uuid, text, text, text);
drop function if exists public.supplier_record_dispatch(boolean, text);
drop function if exists public.supplier_record_inbound(text, text, text, jsonb);
drop function if exists public.admin_supplier_request_mark_contacted(uuid);
drop function if exists public.admin_supplier_request_confirm(uuid, text, timestamptz);
drop function if exists public.admin_supplier_request_unavailable(uuid);
drop function if exists public.admin_resolve_alert(uuid);
drop function if exists public.admin_set_supplier_automation(boolean, boolean);
drop function if exists public.admin_supplier_requests(text);
drop function if exists public.admin_open_alerts();
drop function if exists ezial_private.raise_admin_alert(text, text, uuid, uuid, jsonb);
drop function if exists ezial_private.supplier_request_snapshot(uuid);
drop function if exists ezial_private.assert_admin();
drop table if exists public.supplier_outbound;
drop table if exists public.supplier_messages;
drop table if exists public.supplier_request_lines;
drop table if exists public.admin_alerts;
drop table if exists public.supplier_requests;
drop table if exists public.supplier_automation_settings;

commit;

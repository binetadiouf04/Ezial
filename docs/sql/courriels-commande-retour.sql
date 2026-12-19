-- Retour arrière de courriels-commande.sql (idempotent). Les e-mails déjà en file ou envoyés restent dans email_outbox.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from cron.job where jobname = 'email-dispatch') then
    perform cron.unschedule('email-dispatch');
  end if;
end $$;
drop trigger if exists z_order_mails on public.orders;
drop trigger if exists z_intl_shipped_mail on public.international_shipments;
drop function if exists ezial_private.trg_order_mails();
drop function if exists ezial_private.trg_intl_shipped_mail();
drop function if exists ezial_private.kick_email_dispatch();
drop function if exists ezial_private.enqueue_intl_shipped_email(uuid);
drop function if exists ezial_private.enqueue_order_email(uuid, text);
drop function if exists ezial_private.mail_shell(text, text);
drop index if exists public.email_outbox_once_per_kind;

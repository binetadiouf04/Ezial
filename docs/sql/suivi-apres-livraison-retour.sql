-- Retour arrière de suivi-apres-livraison.sql (les statuts déjà corrigés le restent).
drop trigger if exists z_sync_order_progress on public.delivery_missions;
drop trigger if exists z_sync_order_progress on public.order_shops;
select cron.unschedule(jobid) from cron.job where jobname = 'payment-start-watch';
drop function if exists ezial_private.payment_start_watch();

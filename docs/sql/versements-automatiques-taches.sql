-- Versements automatiques (vendeurs et fournisseurs), exécuté en production le 3 déc. 2026.
-- Fonctions Edge payouts-dispatch et supplier-payouts-dispatch (verify_jwt = false), protégées par le secret
-- partagé payments_reconcile_secret du coffre. Elles n'envoient RIEN tant que :
--   * les secrets ORANGE_MONEY_PAYOUT_ENABLED / _MSISDN / _PIN ne sont pas saisis (compte Orange Money d'Ezial) ;
--   * payment_settings.payouts_enabled (vendeurs) et supplier_automation_settings (fournisseurs) restent éteints.
select cron.unschedule('payouts-dispatch') where exists (select 1 from cron.job where jobname = 'payouts-dispatch');
select cron.schedule('payouts-dispatch', '*/15 * * * *', $cron$
  select net.http_post(url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/payouts-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$cron$);
select cron.unschedule('supplier-payouts-dispatch') where exists (select 1 from cron.job where jobname = 'supplier-payouts-dispatch');
select cron.schedule('supplier-payouts-dispatch', '*/5 * * * *', $cron$
  select net.http_post(url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/supplier-payouts-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$cron$);
-- Retour arrière : select cron.unschedule('payouts-dispatch'); select cron.unschedule('supplier-payouts-dispatch');

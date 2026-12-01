-- Ezial International — mise à jour quotidienne automatique des taux de change (BCE), exécuté en production le 1er déc. 2026.
-- Fonction Edge intl-fx-refresh (verify_jwt = false, secret partagé payments_reconcile_secret du Vault).
-- 16 h 23 UTC : après la publication BCE (~16 h heure d'Europe centrale). Un taux saisi par l'admin reste prioritaire ;
-- sans mise à jour pendant 7 jours, la destination n'est plus proposée (aucun taux codé en dur).
select cron.unschedule('intl-fx-refresh') where exists (select 1 from cron.job where jobname = 'intl-fx-refresh');
select cron.schedule('intl-fx-refresh', '23 16 * * *', $cron$
  select net.http_post(
    url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/intl-fx-refresh',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
$cron$);
-- Retour arrière : select cron.unschedule('intl-fx-refresh');

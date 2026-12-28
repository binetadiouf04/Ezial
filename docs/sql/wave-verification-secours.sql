-- Vérification de secours des paiements Wave chaque minute (fonction Edge wave-reconcile, déployée le 28 déc. 2026).
-- La version en ligne de payments-reconcile ne vérifiait qu'Orange Money : une notification Wave perdue aurait annulé une commande payée.
-- Si payments-reconcile est un jour redéployée depuis ce dépôt (elle contient aussi Wave), arrêter celle-ci :
--   select cron.unschedule('wave-reconcile');
select cron.schedule('wave-reconcile', '* * * * *', $$
  select net.http_post(
    url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/wave-reconcile',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-webhook-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payments_reconcile_secret')),
    body := '{}'::jsonb);
$$);

-- À exécuter après remboursements-automatiques.sql et après l'essai à vide de refunds-dispatch.
select cron.schedule('refunds-dispatch', '*/5 * * * *', $c$
  select net.http_post(url := 'https://lkqezdrdbogtborgjvlw.supabase.co/functions/v1/refunds-dispatch',
    headers := jsonb_build_object('Content-Type','application/json','x-webhook-secret',(select decrypted_secret from vault.decrypted_secrets where name='payments_reconcile_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$c$);
update public.refund_settings set auto_enabled = true, orange_enabled = true, wave_enabled = true, updated_at = now() where id;

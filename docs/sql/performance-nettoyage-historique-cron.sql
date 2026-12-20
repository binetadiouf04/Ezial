-- 20 déc. 2026 — Performance : l'historique des tâches planifiées (cron.job_run_details) faisait 175 000 lignes / 74 Mo,
-- soit les trois quarts de la base (102 Mo), avec des écritures en continu (5 tâches par minute). Exécuté en production :
--  1. purge des lignes de plus de 2 jours, puis VACUUM FULL (base : 102 Mo -> 32 Mo) ;
--  2. purge quotidienne à 03:40 UTC (ci-dessous) ;
--  3. supplier-requests-maintenance passe de chaque minute à toutes les 5 minutes (rappels fournisseurs à 2 h / 4 h : sans effet).
delete from cron.job_run_details where end_time < now() - interval '2 days';
-- vacuum full cron.job_run_details;   (à lancer seul, hors transaction)
select cron.schedule('purge-cron-history', '40 3 * * *', $$ delete from cron.job_run_details where end_time < now() - interval '2 days' $$);
select cron.alter_job((select jobid from cron.job where jobname = 'supplier-requests-maintenance'), schedule := '*/5 * * * *');
-- Retour : select cron.unschedule('purge-cron-history'); select cron.alter_job((select jobid from cron.job where jobname = 'supplier-requests-maintenance'), schedule := '* * * * *');

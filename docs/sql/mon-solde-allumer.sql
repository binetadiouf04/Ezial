-- Allumer les transferts de « Mon solde » : SEULEMENT après l'accord de la personne, puis un petit transfert d'essai par elle.
-- La tâche ne crée jamais de transfert : elle envoie ce qu'elle vient de demander et vérifie un résultat incertain.
-- Éteindre : update public.owner_wallet_settings set transfers_enabled = false; select cron.unschedule('owner-transfers-dispatch');
begin;
update public.owner_wallet_settings set transfers_enabled = true, updated_at = now() where id;
select cron.schedule('owner-transfers-dispatch', '*/5 * * * *', $$select ezial_private.kick_owner_transfers() where exists (select 1 from public.owner_transfers where status in ('requested', 'processing', 'unknown'))$$);
commit;

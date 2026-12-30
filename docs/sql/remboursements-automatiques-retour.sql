-- Arrêt immédiat des remboursements automatiques (les remboursements redeviennent manuels).
update public.refund_settings set auto_enabled = false, orange_enabled = false, wave_enabled = false, updated_at = now() where id;
select cron.unschedule('refunds-dispatch');

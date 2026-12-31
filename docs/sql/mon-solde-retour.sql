-- Retour arrière de mon-solde.sql. À n'utiliser que si aucun transfert n'a été fait (sinon l'historique serait perdu : la garde l'empêche).
begin;
do $$ begin
  if exists (select 1 from public.owner_transfers) then raise exception 'Des transferts existent : éteindre seulement (transfers_enabled = false).'; end if;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'owner-transfers-dispatch';
drop function if exists public.admin_owner_wallet(), public.admin_owner_set_real_balance(text, integer), public.admin_owner_transfer(text, integer, uuid),
  public.admin_owner_transfer_resolve(uuid, boolean), public.owner_transfers_claim(text), public.owner_transfers_to_reconcile(text),
  public.owner_transfer_record_result(uuid, text, text, text, integer);
drop function if exists ezial_private.owner_available(text), ezial_private.owner_account_balance(text), ezial_private.owner_account_flow(text),
  ezial_private.owner_account_due(text), ezial_private.owner_used_today(), ezial_private.kick_owner_transfers(), ezial_private.assert_owner();
drop table if exists public.owner_transfers, public.owner_balance_checks, public.owner_wallet_settings;
commit;

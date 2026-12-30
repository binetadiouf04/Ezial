-- Commande annulée après « prête » : le fournisseur n'est plus payé (30 déc. 2026).
-- Avant : la cliente était remboursée, mais le versement déjà autorisé partait quand même.
--   * versement pas encore envoyé : annulé ;  * déjà envoyé ou payé : « somme à récupérer » + notification à l'administration ;
--   * l'envoi revérifie que la commande n'est pas annulée ;  * commande rétablie puis « prête » : nouveau versement normal.
-- Essayé en transaction annulée : avant envoi, pendant, après paiement, rétablissement.
create or replace function ezial_private.trg_supplier_payout_on_cancel() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p record;
begin
  if not ezial_private.shop_is_official(new.shop_id) then return null; end if;
  for p in select * from public.supplier_payouts x where x.order_id = new.order_id and x.status in ('pending_authorization', 'authorized', 'processing', 'uncertain', 'paid') for update loop
    if p.status in ('pending_authorization', 'authorized') then
      update public.supplier_payouts set status = 'cancelled', failure_reason = 'Commande annulée avant l''envoi' where id = p.id;
      perform ezial_private.payout_event(p.id, 'cancelled', null, jsonb_build_object('reason', 'Commande annulée avant l''envoi'));
      update public.admin_alerts set status = 'resolved', resolved_at = now() where dedupe_key = 'supplier_payout_manual:' || p.id and status = 'open';
    else
      insert into public.payout_recoveries (kind, supplier_payout_id, shop_id, order_id, amount, reason, provider_reference)
      values ('supplier', p.id, new.shop_id, new.order_id, p.amount, 'Commande annulée après versement au fournisseur.', p.provider_reference)
      on conflict do nothing;
      perform public.notify_admins('payout_recovery', 'Commande annulée, mais le fournisseur ' || coalesce((select s.name from public.suppliers s where s.id = p.supplier_id), '') || ' est déjà payé : '
        || ezial_private.fcfa(p.amount) || ' à récupérer.', '/pro/admin/paiements', new.order_id, null, null, new.shop_id);
    end if;
  end loop;
  return null;
end $$;
revoke all on function ezial_private.trg_supplier_payout_on_cancel() from public, anon, authenticated;
drop trigger if exists y_supplier_payout_on_cancel on public.order_shop_cancellations;
create trigger y_supplier_payout_on_cancel after insert on public.order_shop_cancellations for each row execute function ezial_private.trg_supplier_payout_on_cancel();
do $mig$
declare v_def text := replace(pg_get_functiondef('public.supplier_payout_claim(text[],integer)'::regprocedure), E'\r', '');
  v_old text := 'and p.attempts < 3';
  v_new text := 'and p.attempts < 3 and not exists (select 1 from public.orders o where o.id = p.order_id and o.status = ''cancelled'')';
begin
  if position(v_new in v_def) > 0 then return; end if;
  if length(v_def) - length(replace(v_def, v_old, '')) <> length(v_old) then raise exception 'supplier_payout_claim a changé.'; end if;
  execute replace(v_def, v_old, v_new);
end $mig$;

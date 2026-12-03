-- Retour arrière de vendeur-versement-instantane.sql : versement quotidien regroupé, versable dès « prête » en livraison seulement.
-- Les versements déjà créés (un par commande) ne sont pas modifiés.
begin;

drop trigger if exists trg_z_dispatch_instant_payouts on public.seller_transactions;
drop function if exists ezial_private.trg_dispatch_instant_payouts();

do $patch$
declare v_def text;
  v_new text := 'v_ok := v_paid and (v_delivered or (os.fulfillment_type = ''delivery'' and os.status = ''ready'')) and not v_claim_open;';
  v_cur text := E'-- Versement instantané : versable dès « prête », livraison ou retrait (vendeur-versement-instantane.sql).\n  v_ok := v_paid and (v_delivered or os.status in (''ready'', ''ready_for_pickup'')) and not v_claim_open;';
begin
  v_def := replace(pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure), E'\r', '');
  if position(v_cur in v_def) = 0 then return; end if;   -- déjà retirée
  execute replace(v_def, v_cur, v_new);
end $patch$;

update public.payment_settings set payout_frequency = 'daily', updated_at = now() where id and payout_frequency = 'instant';
alter table public.payment_settings drop constraint if exists payment_settings_payout_frequency_check;
alter table public.payment_settings add constraint payment_settings_payout_frequency_check check (payout_frequency in ('daily', 'weekly'));

-- payouts_prepare_due reste compatible (comportement regroupé hors fréquence « instant »).
commit;

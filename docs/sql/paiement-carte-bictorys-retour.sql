-- Retour arrière de paiement-carte-bictorys.sql.
-- À n'exécuter que si AUCUNE commande ni tentative « card » n'existe (sinon les contraintes d'origine échouent :
-- la transaction est alors annulée sans rien changer).
begin;

select cron.unschedule('card-payments-reconcile') where exists (select 1 from cron.job where jobname = 'card-payments-reconcile');

drop trigger if exists trg_a_set_card_payment on public.orders;
drop function if exists ezial_private.trg_orders_set_card_payment();

do $patch$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.create_order(jsonb)'::regprocedure);
  execute replace(v_def, 'v_payment_method not in (''wave'', ''orange_money'', ''paypal'', ''card'')', 'v_payment_method not in (''wave'', ''orange_money'', ''paypal'')');
  v_def := pg_get_functiondef('public.admin_record_manual_refund(uuid,text,text)'::regprocedure);
  execute replace(v_def, 'p_method not in (''orange_money'', ''wave'', ''especes'', ''virement'', ''autre'', ''carte_bictorys'')', 'p_method not in (''orange_money'', ''wave'', ''especes'', ''virement'', ''autre'')');
end $patch$;

drop function if exists public.payments_create_card_transaction(uuid, uuid);
drop function if exists public.payments_record_card_verification(uuid, text, integer, text, text, integer, text);
drop function if exists public.payments_card_candidates(integer);
drop function if exists public.card_payments_record_api_status(boolean, boolean, text, boolean, text);
drop function if exists public.admin_card_refund_prepare(uuid);
drop function if exists public.card_refund_complete(uuid, text, uuid, text);
drop function if exists public.admin_card_payment_overview();
drop function if exists public.admin_set_card_payment(boolean);
drop function if exists public.admin_set_card_fees(numeric, integer);
drop function if exists public.card_payment_available();
drop function if exists ezial_private.card_payment_open(uuid);
drop table if exists public.card_payment_settings;

alter table public.orders drop constraint orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check (payment_method = any (array['wave', 'orange_money', 'paypal']));
alter table public.payment_transactions drop constraint payment_transactions_provider_check;
alter table public.payment_transactions add constraint payment_transactions_provider_check check (provider = any (array['wave', 'orange_money']));
alter table public.payment_events drop constraint payment_events_provider_check;
alter table public.payment_events add constraint payment_events_provider_check check (provider = any (array['wave', 'orange_money']));
alter table public.payment_anomalies drop constraint payment_anomalies_kind_check;
alter table public.payment_anomalies add constraint payment_anomalies_kind_check check (kind = any (array['late_payment_on_cancelled_order', 'double_payment', 'amount_mismatch', 'payment_uncertain']));
alter table public.customer_refunds drop constraint customer_refunds_manual_method_check;
alter table public.customer_refunds add constraint customer_refunds_manual_method_check check (manual_method is null or manual_method = any (array['orange_money', 'wave', 'especes', 'virement', 'autre']));
alter table public.order_shop_cancellations drop constraint order_shop_cancellations_refund_method_check;
alter table public.order_shop_cancellations add constraint order_shop_cancellations_refund_method_check check (refund_method is null or refund_method = any (array['orange_money', 'wave', 'virement', 'autre']));
alter table public.payment_transactions drop column if exists provider_fee;

commit;

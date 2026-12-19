-- Administration : tableau « Soldes par moyen » (Orange Money, Wave) — ce qui est entré, sorti et à venir.
-- Estimation faite à partir des données d'Ezial (encaissements confirmés, versements réussis), PAS le solde réel
-- des comptes. Frais estimés d'après le contrat Orange : 1 % à l'encaissement, 0,8 % au versement (Orange) ;
-- Wave : 1 % à l'encaissement, versement non estimé. Lecture seule, réservée aux administrateurs.
-- Idempotent. Retour : admin-soldes-par-moyen-retour.sql.
create or replace function public.admin_provider_flows()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_out jsonb := '[]'::jsonb; p text;
  c_orders numeric; c_subs numeric; n_orders int; n_subs int;
  pd_sell numeric; pd_sup numeric; pd_drv numeric; pd_ref numeric; n_paid int;
  pe_sell numeric; pe_sup numeric; pe_drv numeric;
  v_collected numeric; v_paid numeric; v_fee_in numeric; v_fee_out numeric; v_out_rate numeric;
begin
  if not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Action réservée aux administrateurs.' using errcode = '42501';
  end if;
  foreach p in array array['orange_money', 'wave'] loop
    select coalesce(sum(amount), 0), count(*) into c_orders, n_orders from public.payment_transactions where provider = p and status = 'confirmed';
    c_subs := 0; n_subs := 0;
    if to_regclass('public.subscription_payment_attempts') is not null then
      execute 'select coalesce(sum(amount), 0), count(*) from public.subscription_payment_attempts where provider = $1 and status = ''confirmed''' into c_subs, n_subs using p;
    end if;
    select coalesce(sum(amount), 0), count(*) into pd_sell, n_paid from public.seller_payouts where provider = p and status = 'succeeded';
    select coalesce(sum(amount), 0) into pd_sup from public.supplier_payouts where provider = p and status in ('paid', 'succeeded');
    select coalesce(sum(amount), 0) into pd_drv from public.driver_withdrawals where provider = p and status = 'succeeded';
    select coalesce(sum(amount), 0) into pd_ref from public.customer_refunds where provider = p and status in ('paid', 'succeeded');
    select coalesce(sum(amount), 0) into pe_sell from public.seller_payouts where provider = p and status not in ('succeeded', 'failed', 'cancelled');
    select coalesce(sum(amount), 0) into pe_sup from public.supplier_payouts where provider = p and status not in ('paid', 'succeeded', 'failed', 'cancelled', 'rejected', 'draft');
    select coalesce(sum(amount), 0) into pe_drv from public.driver_withdrawals where provider = p and status in ('requested', 'processing', 'unknown');
    v_collected := c_orders + c_subs;
    v_paid := pd_sell + pd_sup + pd_drv + pd_ref;
    v_out_rate := case when p = 'orange_money' then 0.008 else 0 end;
    v_fee_in := round(v_collected * 0.01);
    v_fee_out := round((pd_sell + pd_sup + pd_drv) * v_out_rate);
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'provider', p,
      'collected', v_collected, 'collectedOrders', c_orders, 'collectedSubscriptions', c_subs, 'collectedCount', n_orders + n_subs,
      'paidSellers', pd_sell, 'paidSuppliers', pd_sup, 'paidDrivers', pd_drv, 'refunds', pd_ref,
      'paidTotal', v_paid,
      'pendingSellers', pe_sell, 'pendingSuppliers', pe_sup, 'pendingDrivers', pe_drv, 'pendingTotal', pe_sell + pe_sup + pe_drv,
      'feesIn', v_fee_in, 'feesOut', v_fee_out, 'feesOutEstimated', p = 'orange_money',
      'balanceEstimate', round(v_collected - v_paid - v_fee_in - v_fee_out),
      'afterPending', round(v_collected - v_paid - v_fee_in - v_fee_out - (pe_sell + pe_sup + pe_drv) * (1 + v_out_rate))
    ));
  end loop;
  return v_out;
end $$;
revoke all on function public.admin_provider_flows() from public, anon;
grant execute on function public.admin_provider_flows() to authenticated;

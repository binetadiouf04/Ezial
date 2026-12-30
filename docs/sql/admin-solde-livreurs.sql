-- Admin > Livreurs : solde de chaque livreur, ce qui lui a été payé et ce qu'il reste à lui payer (demande de la personne, 30 déc. 2026).
-- Lecture seule, réservée à l'administration. Mêmes chiffres que l'écran « Mes gains » du livreur (ezial_private.driver_wallet_numbers).
-- À exécuter après livreur-primes.sql. Idempotent. Retour : drop function public.admin_driver_wallets(uuid);
create or replace function public.admin_driver_wallets(p_driver_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform ezial_private.assert_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'driverId', p.id, 'due', n.available, 'inProgress', n.reserved, 'paid', n.withdrawn, 'upcoming', n.pending_gains, 'earned', n.earned,
      'payments', case when p_driver_id is null then null else coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'amount', w.amount, 'status', w.status,
          'provider', w.provider, 'manual', w.manual_reference is not null, 'at', coalesce(w.completed_at, w.created_at)) order by w.created_at desc)
          from (select * from public.driver_withdrawals where driver_id = p.id order by created_at desc limit 50) w), '[]'::jsonb) end,
      'bonuses', case when p_driver_id is null then null else ezial_private.driver_bonus_list(p.id) end,
      'deliveries', case when p_driver_id is null then null else coalesce((select jsonb_agg(jsonb_build_object('orderId', d.order_id, 'orderNumber', d.order_number,
          'neighborhood', d.neighborhood, 'gain', d.gain, 'deliveredAt', d.delivered_at) order by d.delivered_at desc nulls first)
          from (select m.order_id, o.order_number, o.neighborhood, greatest(coalesce(m.driver_earning, 0), 0) as gain, m.delivered_at
                  from public.delivery_missions m join public.orders o on o.id = m.order_id
                 where m.driver_id = p.id and m.status not in ('available', 'cancelled') order by m.delivered_at desc nulls first limit 50) d), '[]'::jsonb) end))
    from public.profiles p cross join lateral ezial_private.driver_wallet_numbers(p.id) n
   where p.role = 'driver' and (p_driver_id is null or p.id = p_driver_id)), '[]'::jsonb);
end $$;
revoke all on function public.admin_driver_wallets(uuid) from public, anon;
grant execute on function public.admin_driver_wallets(uuid) to authenticated;

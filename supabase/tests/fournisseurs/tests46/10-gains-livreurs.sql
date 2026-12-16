-- Gains des livreurs = frais de livraison (docs/sql/livreurs-gains-frais-livraison.sql).
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; v_o uuid; v_m uuid; v_e numeric;
begin
  insert into public.orders (customer_id, payment_method, first_name, delivery_fee, is_urgent, urgent_fee)
  values (cust, 'orange_money', 'Awa', 1200, true, 500) returning id into v_o;
  insert into public.order_shops (order_id, shop_id, status, fulfillment_type)
  select v_o, id, 'ready', 'delivery' from public.shops limit 1;
  delete from public.delivery_missions where order_id = v_o;
  v_m := ezial_private.ensure_delivery_mission(v_o);
  select driver_earning into v_e from public.delivery_missions where id = v_m;
  perform tests.check(v_e = 1700, 'Gain livreur = frais de livraison + urgence (1 200 + 500 = 1 700)');
  perform tests.check(ezial_private.ensure_delivery_mission(v_o) is null and (select count(*) from public.delivery_missions where order_id = v_o) = 1,
    'Gain livreur : une seule mission par commande (deuxième appel sans effet)');
end $$;

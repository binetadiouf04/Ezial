-- Soldes par moyen (docs/sql/admin-soldes-par-moyen.sql).
select tests.reset();
do $$
declare admin uuid := '00000000-0000-4000-8000-0000000000a1'; cust uuid := '00000000-0000-4000-8000-0000000000c1';
  j jsonb; om jsonb; wv jsonb; e text; o1 uuid; o2 uuid; sh uuid;
begin
  select id into sh from public.shops limit 1;
  delete from public.seller_payouts; delete from public.seller_payout_methods; delete from public.payment_transactions;
  insert into public.seller_payout_methods (shop_id, provider, phone, status, holder_name) values (sh, 'orange_money', '+221771112233', 'approved', 'Awa'), (sh, 'wave', '+221771112244', 'approved', 'Awa');
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q54') returning id into o1;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q54b') returning id into o2;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values
    (o1, 'orange_money', 'failed', 5000, 'q54-2'), (o1, 'orange_money', 'confirmed', 10000, 'q54-1'), (o2, 'wave', 'confirmed', 2000, 'q54-3');
  insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, status, idempotency_key) values
    (sh, (select id from public.seller_payout_methods where shop_id = sh and provider = 'orange_money'), 'orange_money', '+221771112233', 6000, 'succeeded', 'q54-p1'),
    (sh, (select id from public.seller_payout_methods where shop_id = sh and provider = 'orange_money'), 'orange_money', '+221771112233', 1000, 'scheduled', 'q54-p2'),
    (sh, (select id from public.seller_payout_methods where shop_id = sh and provider = 'wave'), 'wave', '+221771112244', 500, 'succeeded', 'q54-p3');
  perform tests.as_user(cust); e := tests.err('select public.admin_provider_flows()'); perform tests.as_system();
  perform tests.check(e like '%réservée aux administrateurs%', 'Soldes : refusé à un client');
  perform tests.as_user(admin); j := public.admin_provider_flows(); perform tests.as_system();
  select x into om from jsonb_array_elements(j) x where x->>'provider' = 'orange_money';
  select x into wv from jsonb_array_elements(j) x where x->>'provider' = 'wave';
  perform tests.check((om->>'collected')::int = 10000 and (om->>'paidSellers')::int = 6000 and (om->>'pendingSellers')::int = 1000, 'Orange Money : encaissé 10 000, versé 6 000, en attente 1 000 (l''échec n''est pas compté)');
  perform tests.check((om->>'feesIn')::int = 100 and (om->>'feesOut')::int = 48, 'Orange Money : frais estimés 1 % (100) et 0,8 % (48)');
  perform tests.check((om->>'balanceEstimate')::int = 10000 - 6000 - 100 - 48 and (om->>'afterPending')::int = 10000 - 6000 - 100 - 48 - 1008, 'Orange Money : solde estimé 3 852, après versements en attente 2 844');
  perform tests.check((wv->>'collected')::int = 2000 and (wv->>'paidSellers')::int = 500 and (wv->>'feesIn')::int = 20 and (wv->>'balanceEstimate')::int = 2000 - 500 - 20, 'Wave : encaissé 2 000, versé 500, solde estimé 1 480');
  delete from public.seller_payouts; delete from public.seller_payout_methods; delete from public.payment_transactions;
end $$;
select tests.reset();

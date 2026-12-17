-- Paiement manuel des vendeuses (docs/sql/paiement-manuel-vendeurs.sql) : règle le versement prévu et les ventes disponibles, sans double versement.
select tests.reset();
delete from public.seller_payouts; delete from public.seller_payout_methods;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; owner uuid := '00000000-0000-4000-8000-0000000000d2'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  shop uuid := '00000000-0000-4000-8000-0000000000b2'; oid uuid; osid uuid; tx uuid; pay uuid; r jsonb; e text; n int;
begin
  update public.payment_settings set orange_money_enabled = true, payouts_enabled = false;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q50') returning id into oid;
  insert into public.order_shops (order_id, shop_id, fulfillment_type, status, subtotal, commission_amount, net_amount) values (oid, shop, 'delivery', 'ready', 9000, 900, 8100) returning id into osid;
  insert into public.seller_payout_methods (shop_id, provider, phone, status, holder_name) values (shop, 'orange_money', '+221771234567', 'approved', 'Awa Test');
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'orange_money', 'confirmed', 9000, 'pt-' || oid);
  select id into tx from public.seller_transactions where order_shop_id = osid and type = 'sale';
  if tx is null then insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) values (shop, oid, osid, 'sale', 9000, 900, 8100, 'pending') returning id into tx; end if;
  perform ezial_private.refresh_order_shop_eligibility(osid);

  -- Droits
  perform tests.as_user(owner);
  e := tests.err('select public.admin_sellers_owed()');
  perform tests.check(e is not null and e <> 'aucune erreur', 'Une vendeuse ne voit pas la liste des sommes dues');
  e := tests.err(format('select public.admin_pay_shop_manually(%L, ''orange_money'', ''MP123456'', null)', shop));
  perform tests.check(e is not null and e <> 'aucune erreur', 'Une vendeuse ne peut pas se payer elle-même');
  perform tests.as_user(admin);
  r := public.admin_sellers_owed();
  perform tests.check((select (x->>'available')::int from jsonb_array_elements(r) x where x->>'shopId' = shop::text) = 8100, 'Liste : 8 100 FCFA disponibles pour la boutique');
  perform tests.check((select x->'methods'->0->>'provider' from jsonb_array_elements(r) x where x->>'shopId' = shop::text) = 'orange_money', 'Liste : compte Orange Money validé affiché');

  -- Contrôles
  e := tests.err(format('select public.admin_pay_shop_manually(%L, ''orange_money'', ''ab'', null)', shop));
  perform tests.check(e like '%référence du paiement%', 'Référence obligatoire');
  e := tests.err(format('select public.admin_pay_shop_manually(%L, ''wave'', ''MP123456'', null)', shop));
  perform tests.check(e like '%pas de compte Wave validé%', 'Moyen sans compte validé refusé');
  perform tests.as_system();

  -- Cas de la personne : versement automatique prévu, jamais envoyé, puis paiement manuel
  update public.payment_settings set payouts_enabled = true, payout_frequency = 'instant';
  perform public.payouts_prepare_due();
  select id into pay from public.seller_payouts where shop_id = shop;
  update public.payment_settings set payouts_enabled = false;
  perform tests.as_user(admin);
  e := tests.err(format('select public.record_seller_payout(%L, 8100)', shop));
  perform tests.check(e like '%dépasse le solde restant dû%', 'Ancien écran : refuse (reste dû 0), comme sur la capture');
  r := public.admin_pay_shop_manually(shop, 'orange_money', 'MP123456', 'Payé à la main');
  perform tests.as_system();
  perform tests.check((r->>'amount')::int = 8100, 'Paiement manuel : 8 100 FCFA réglés');
  perform tests.check((select status from public.seller_payouts where id = pay) = 'succeeded' and (select manual_reference from public.seller_payouts where id = pay) = 'MP123456', 'Versement prévu réglé, référence conservée');
  perform tests.check((select status from public.seller_transactions where id = tx) = 'paid', 'La vente est marquée versée');
  perform tests.check((select count(*) from public.seller_transactions where payout_id = pay and type = 'payout') = 1, 'Une seule ligne « versé »');
  perform tests.check(exists (select 1 from public.notifications where user_id = owner and type = 'payout_completed'), 'La vendeuse est prévenue');

  -- Pas de double versement : rien à verser, et les versements automatiques ne repayent pas
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_pay_shop_manually(%L, ''orange_money'', ''MP999999'', null)', shop));
  perform tests.as_system();
  perform tests.check(e like '%Rien à verser%', 'Deuxième paiement : rien à verser');
  update public.payment_settings set payouts_enabled = true;
  perform tests.check(public.payouts_prepare_due() = 0, 'Versements automatiques réactivés : aucun nouveau versement (pas de double)');
  update public.payment_settings set payouts_enabled = false;

  -- Ventes disponibles sans versement préparé (versements automatiques éteints)
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q50b') returning id into oid;
  insert into public.order_shops (order_id, shop_id, fulfillment_type, status, subtotal, commission_amount, net_amount) values (oid, shop, 'delivery', 'ready', 5000, 500, 4500) returning id into osid;
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'orange_money', 'confirmed', 5000, 'pt-' || oid);
  select id into tx from public.seller_transactions where order_shop_id = osid and type = 'sale';
  if tx is null then insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) values (shop, oid, osid, 'sale', 5000, 500, 4500, 'pending') returning id into tx; end if;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  perform tests.as_user(admin);
  r := public.admin_pay_shop_manually(shop, 'orange_money', 'MP555555', null);
  perform tests.as_system();
  perform tests.check((r->>'amount')::int = 4500 and (select status from public.seller_transactions where id = tx) = 'paid', 'Vente disponible sans versement préparé : créée et réglée (4 500 FCFA)');

  -- Envoi automatique en cours : refus (jamais de double)
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q50c') returning id into oid;
  insert into public.seller_payouts (shop_id, payout_method_id, provider, recipient_phone, amount, idempotency_key, status)
    values (shop, (select id from public.seller_payout_methods where shop_id = shop and provider = 'orange_money'), 'orange_money', '+221771234567', 100, 'q50-processing', 'processing');
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_pay_shop_manually(%L, ''orange_money'', ''MP777777'', null)', shop));
  perform tests.as_system();
  perform tests.check(e like '%envoi automatique est en cours%', 'Envoi automatique en cours : paiement manuel refusé');
  -- Boutique officielle : jamais
  perform tests.as_user(admin);
  e := tests.err(format('select public.admin_pay_shop_manually((select id from public.shops where is_official limit 1), ''orange_money'', ''MP888888'', null)'));
  perform tests.as_system();
  perform tests.check(e like '%officielle%' or e like '%introuvable%', 'Boutique officielle : jamais versée');
end $$;

-- Versements automatiques : plus de demande de versement, pas de double versement (docs/sql/versements-automatiques-vendeurs.sql).
-- Le run.sh insère une ancienne demande non lue AVANT la seconde application de la migration (tests.ctx est vidé par reset).
do $$
begin
  perform tests.check(not exists (select 1 from public.admin_notifications where type = 'seller_payout_request' and not is_read)
                      and exists (select 1 from public.admin_notifications where type = 'seller_payout_request' and title = 'Q33 ancienne demande'),
    'Anciennes demandes de versement : marquées lues, conservées');
end $$;
select tests.reset();
delete from public.seller_payouts; delete from public.seller_payout_methods;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; owner uuid := '00000000-0000-4000-8000-0000000000d2';
  admin uuid := '00000000-0000-4000-8000-0000000000a1';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  r jsonb; oid uuid; osid uuid; shop uuid; tx uuid; e text; n int; pay uuid;
begin
  update public.payment_settings set orange_money_enabled = true;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q33') returning id into oid;
  shop := '00000000-0000-4000-8000-0000000000b2';
  insert into public.order_shops (order_id, shop_id, fulfillment_type, status, subtotal, commission_amount, net_amount)
    values (oid, shop, 'delivery', 'ready', 9000, 900, 8100) returning id into osid;
  insert into public.seller_payout_methods (shop_id, provider, phone, status) values (shop, 'orange_money', '+221771234567', 'approved');
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'orange_money', 'confirmed', 9000, 'pt-' || oid);
  select id into tx from public.seller_transactions where order_shop_id = osid and type = 'sale';
  if tx is null then
    insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status)
      values (shop, oid, osid, 'sale', 9000, 900, 8100, 'pending') returning id into tx;
  end if;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  perform tests.check((select status from public.seller_transactions where id = tx) = 'available', 'Commande payée et prête : vente à verser');

  -- 1. Demande de versement : refusée avec un message clair, aucune notification admin
  perform tests.as_user(owner);
  e := tests.err(format('select public.request_seller_payout(%L)', shop));
  perform tests.as_system();
  perform tests.check(e like '%versements sont automatiques%', 'Demande de versement refusée : « Les versements sont automatiques »');
  perform tests.check(not exists (select 1 from public.admin_notifications where type = 'seller_payout_request'), 'Demande refusée : aucune notification admin créée');

  -- 2. Une vente = une seule ligne « vente » par part de commande
  e := tests.err(format('insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) values (%L, %L, %L, ''sale'', 9000, 900, 8100, ''available'')', shop, oid, osid));
  perform tests.check(e like '%seller_transactions_one_sale_per_part%', 'Doublon de vente pour une même part refusé');

  -- 3. Versement automatique : préparé une fois, enregistré « versé » une fois
  update public.payment_settings set payouts_enabled = true, payout_frequency = 'instant';
  n := public.payouts_prepare_due();
  perform tests.check(n = 1 and public.payouts_prepare_due() = 0, 'Versement automatique préparé une seule fois');
  select id into pay from public.seller_payouts where shop_id = shop;

  -- 4. Versement manuel refusé tant que les versements automatiques sont actifs
  perform tests.as_user(admin);
  e := tests.err(format('select public.record_seller_payout(%L, 100)', shop));
  perform tests.as_system();
  perform tests.check(e like '%versements automatiques sont actifs%double versement%', 'Versement manuel refusé pendant les versements automatiques');

  -- 5. Versements automatiques éteints : le reste dû déduit le versement automatique en cours
  update public.payment_settings set payouts_enabled = false;
  perform tests.as_user(admin);
  e := tests.err(format('select public.record_seller_payout(%L, 100)', shop));
  perform tests.as_system();
  perform tests.check(e like '%dépasse le solde restant dû%', 'Versement manuel : le versement automatique en cours est déduit du reste dû');

  update public.payment_settings set payouts_enabled = true;
  perform tests.check(public.payouts_record_result(pay, 'succeeded', 'ref-q33', null) = 'succeeded', 'Versement automatique réussi');
  perform tests.check(public.payouts_record_result(pay, 'succeeded', 'ref-q33', null) = 'succeeded'
                      and (select count(*) from public.seller_transactions where payout_id = pay and type = 'payout') = 1,
    'Résultat reçu deux fois : une seule ligne « versé »');
  e := tests.err(format('insert into public.seller_transactions (shop_id, type, gross_amount, commission_amount, net_amount, status, payout_id) values (%L, ''payout'', 0, 0, 8100, ''paid'', %L)', shop, pay));
  perform tests.check(e like '%seller_transactions_one_ledger_per_payout%', 'Deuxième ligne « versé » pour un même versement refusée');
  perform tests.check((select status from public.seller_transactions where id = tx) = 'paid', 'La vente est marquée versée');
  perform tests.check(public.payouts_prepare_due() = 0, 'Vente versée : jamais reversée');

  -- 6. Paiements clients inchangés : une nouvelle commande Orange Money est acceptée et « à payer »
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Q33 bis') returning id into oid;
  perform tests.check((select payment_required from public.orders where id = oid), 'Paiement client Orange Money inchangé (commande « à payer »)');
end $$;
select tests.reset();
delete from public.seller_payouts; delete from public.seller_payout_methods;

-- Versement instantané : versable dès « prête » (livraison et retrait), un versement par commande, envoi immédiat.
select tests.reset();
delete from public.seller_payouts; delete from public.seller_payout_methods; delete from net.calls;
update public.payment_settings set payouts_enabled = true, payout_frequency = 'instant';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  r jsonb; oid uuid; oid2 uuid; oid3 uuid; osid uuid; osid2 uuid; osid3 uuid; shop uuid; tx uuid; st text; n int;
begin
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  select id, shop_id into osid, shop from public.order_shops where order_id = oid limit 1;
  insert into public.seller_payout_methods (shop_id, provider, phone, status) values (shop, 'orange_money', '+221771234567', 'approved');
  insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) values (shop, oid, osid, 'sale', 9000, 900, 8100, 'pending') returning id into tx;
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'orange_money', 'confirmed', 9000, 'pt-' || oid);

  -- Retrait en boutique « prête » : versable tout de suite (nouvelle règle)
  update public.order_shops set fulfillment_type = 'pickup', status = 'preparing' where id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Retrait « en préparation » : en attente');
  update public.order_shops set status = 'ready_for_pickup' where id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'available', 'Retrait « prête » : la part devient versable sans attendre le retrait');
  perform tests.check((select count(*) from net.calls where url like '%/functions/v1/payouts-dispatch') >= 1, 'Envoi immédiat : payouts-dispatch appelé dès que la part devient versable');

  -- Un versement pour cette commande, montant exact
  n := public.payouts_prepare_due();
  perform tests.check(n = 1 and (select count(*) from public.seller_payouts) = 1, 'Un versement préparé immédiatement');
  perform tests.check((select amount = (select sum(net_amount) from public.seller_transactions where order_shop_id = osid and type = 'sale' and status = 'available')
                        and provider = 'orange_money' and idempotency_key like 'payout_os_' || osid || '_orange_money_%' from public.seller_payouts),
    'Versement = parts nettes de cette commande, par Orange Money, clé propre à la commande');
  perform tests.check((select payout_id is not null from public.seller_transactions where id = tx), 'Part rattachée au versement');
  perform tests.check(public.payouts_prepare_due() = 0, 'Rien en double au passage suivant');

  -- Deuxième commande de la même boutique, en livraison : versée aussi sans attendre la fin du premier versement
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system(); oid2 := (r->'order'->>'id')::uuid;
  select id into osid2 from public.order_shops where order_id = oid2 limit 1;
  insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) values (shop, oid2, osid2, 'sale', 5000, 500, 4500, 'pending');
  update public.orders set payment_status = 'paid' where id = oid2;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid2, 'orange_money', 'confirmed', 5000, 'pt-' || oid2);
  update public.order_shops set fulfillment_type = 'delivery', status = 'ready' where id = osid2;
  perform ezial_private.refresh_order_shop_eligibility(osid2);
  n := public.payouts_prepare_due();
  perform tests.check(n = 1 and (select count(*) from public.seller_payouts where shop_id = shop) = 2, 'Livraison « prête » : deuxième versement immédiat, même si le premier n''est pas terminé');
  perform tests.check((select amount from public.seller_payouts where idempotency_key like 'payout_os_' || osid2 || '%')
                       = (select sum(net_amount) from public.seller_transactions where order_shop_id = osid2 and type = 'sale' and status = 'available'), 'Chaque versement = la part de sa propre commande uniquement');

  -- Réclamation ouverte : jamais versable
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system(); oid3 := (r->'order'->>'id')::uuid;
  select id into osid3 from public.order_shops where order_id = oid3 limit 1;
  insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) values (shop, oid3, osid3, 'sale', 3000, 300, 2700, 'pending') returning id into tx;
  update public.orders set payment_status = 'paid' where id = oid3;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid3, 'orange_money', 'confirmed', 3000, 'pt-' || oid3);
  insert into public.order_claims (order_shop_id, status) values (osid3, 'demande_recue');
  update public.order_shops set fulfillment_type = 'delivery', status = 'ready' where id = osid3;
  perform ezial_private.refresh_order_shop_eligibility(osid3);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Réclamation ouverte : la part prête reste en attente');
  delete from public.order_claims where order_shop_id = osid3;

  -- Paiement non confirmé : jamais versable
  update public.payment_transactions set status = 'failed' where order_id = oid3;
  perform ezial_private.refresh_order_shop_eligibility(osid3);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Paiement non confirmé : jamais versable');
  update public.payment_transactions set status = 'confirmed' where order_id = oid3;

  -- Interrupteur éteint : rien n'est préparé ni envoyé
  delete from net.calls;
  update public.payment_settings set payouts_enabled = false;
  perform ezial_private.refresh_order_shop_eligibility(osid3);
  perform tests.check(public.payouts_prepare_due() = 0 and (select count(*) from net.calls) = 0, 'Versements éteints : rien préparé, aucun envoi');
  update public.payment_settings set payouts_enabled = true;

  -- Mode quotidien (retour arrière possible) : regroupement, un seul versement en cours par boutique
  update public.payment_settings set payout_frequency = 'daily';
  perform tests.check(public.payouts_prepare_due() = 0, 'Mode quotidien : pas de nouveau versement tant qu''un versement de la boutique est en cours');
  update public.seller_payouts set status = 'succeeded' where shop_id = shop;
  n := public.payouts_prepare_due();
  perform tests.check(n = 1 and (select amount from public.seller_payouts where idempotency_key like 'payout_' || shop || '%')
                       = (select sum(net_amount) from public.seller_transactions where order_shop_id = osid3 and type = 'sale' and status = 'available'), 'Mode quotidien : les parts en attente sont regroupées en un versement');
  update public.payment_settings set payout_frequency = 'instant';
end $$;

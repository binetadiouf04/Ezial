-- Vendeurs : la part devient versable quand elle est « prête » (au lieu de la livraison)
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1';
  p2 uuid := '00000000-0000-4000-8000-0000000000e2'; v2 uuid := '00000000-0000-4000-8000-0000000000f2';
  r jsonb; oid uuid; osid uuid; tx uuid; st text;
begin
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','77 123 45 67','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  select id into osid from public.order_shops where order_id = oid limit 1;
  insert into public.seller_transactions (shop_id, order_id, order_shop_id, type, gross_amount, commission_amount, net_amount, status) select shop_id, order_id, id, 'sale', 9000, 900, 8100, 'pending' from public.order_shops where id = osid returning id into tx;
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'wave', 'confirmed', 9000, 'pt-' || oid);
  -- Part préparée mais pas prête : rien ne bouge
  update public.order_shops set status = 'preparing', fulfillment_type = 'delivery' where id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Part « en préparation » : l''argent reste en attente');
  -- Prête : versable
  update public.order_shops set status = 'ready' where id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'available', 'Part « prête » (paiement confirmé) : l''argent devient disponible sans attendre la livraison');
  perform tests.check((select available_at is not null from public.seller_transactions where id = tx), 'Date de mise à disposition enregistrée');
  -- Réclamation ouverte : une part en attente ne devient pas disponible (la remise en attente d'une part déjà disponible est la règle de production, inchangée)
  update public.seller_transactions set status = 'pending', available_at = null where id = tx;
  insert into public.order_claims (order_shop_id, status) values (osid, 'demande_recue');
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Réclamation ouverte : la part prête ne devient pas disponible');
  delete from public.order_claims where order_shop_id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'available', 'Réclamation retirée : disponible');
  -- Paiement du client non confirmé : jamais versable
  update public.seller_transactions set status = 'pending', available_at = null where id = tx;
  update public.payment_transactions set status = 'failed' where order_id = oid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Paiement du client non confirmé : jamais versable, même prête');
  update public.payment_transactions set status = 'confirmed' where order_id = oid;
  -- Retrait en boutique : règle inchangée (jamais versable à « prête pour retrait »)
  update public.order_shops set fulfillment_type = 'pickup', status = 'ready_for_pickup' where id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'pending', 'Retrait en boutique « prêt pour retrait » : règle inchangée, pas versable');
  -- Annulée : la vente non versée est annulée
  update public.order_shops set fulfillment_type = 'delivery', status = 'ready' where id = osid;
  update public.order_shops set status = 'cancelled' where id = osid;
  perform ezial_private.refresh_order_shop_eligibility(osid);
  select status into st from public.seller_transactions where id = tx; perform tests.check(st = 'cancelled', 'Part annulée : vente annulée, rien à verser');
end $$;

-- Le paiement du fournisseur suit le moyen de paiement initial de l'acheteur
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; drv uuid := '00000000-0000-4000-8000-0000000000aa';
  p3 uuid := '00000000-0000-4000-8000-0000000000e3'; v3 uuid := '00000000-0000-4000-8000-0000000000f3';
  sa uuid; r jsonb; oid uuid; rq uuid; mid uuid; st uuid; pay record; e text; i integer; method text;
begin
  select id into sa from public.suppliers where lower(name) = 'dg fashion';
  perform set_config('ezial.supplier_link', 'on', true);
  update public.product_suppliers set supplier_id = sa, supplier = 'Dg Fashion' where product_id = p3;
  perform set_config('ezial.supplier_link', 'off', true);
  delete from public.supplier_product_costs; insert into public.supplier_product_costs (product_id, variant_id, unit_cost) values (p3, null, 9000);
  update public.suppliers set payment_phone = '+221771112233', payment_beneficiary_name = 'Dg Fashion', payment_verified_at = now(), preferred_payment_provider = 'both' where id = sa;
  perform tests.check(exists (select 1 from public.suppliers where id = sa and preferred_payment_provider = 'both'), '« Les deux » accepté par la fiche fournisseur');
  e := tests.err('update public.suppliers set preferred_payment_provider = ''paypal'' where lower(name) = ''dg fashion'''); perform tests.check(e like '%suppliers_provider_check%', 'Moyen inconnu refusé');
  -- Deux commandes : payées par Wave, puis par Orange Money
  for i in 1..2 loop
    method := case i when 1 then 'wave' else 'orange_money' end;
    perform tests.as_user(cust);
    r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p3,'variantId',v3,'quantity',1))));
    perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
    update public.orders set payment_status = 'paid', payment_method = method where id = oid;
    perform tests.check(ezial_private.supplier_provider_for_order(sa, oid) = method, 'Fournisseur « les deux » : payé par ' || method || ' quand l''acheteur a payé par ' || method);
    select id into rq from public.supplier_requests where order_id = oid and supplier_id = sa;
    perform tests.as_user(admin); perform public.admin_supplier_request_confirm(rq, 'demain', null); perform tests.as_system();
    select id into mid from public.delivery_missions where order_id = oid; select id into st from public.supplier_pickup_stops where mission_id = mid;
    update public.delivery_missions set status = 'accepted', driver_id = drv where id = mid;
    perform tests.as_user(drv); perform public.driver_supplier_stop_en_route(st); perform tests.as_system();
    select provider, status into pay from public.supplier_payouts where supplier_request_id = rq;
    perform tests.check(pay.provider = method and pay.status in ('pending_authorization', 'authorized'), 'Versement créé avec le moyen initial de l''acheteur (' || method || ') [' || coalesce(pay.provider, 'null') || '/' || coalesce(pay.status, 'null') || ']');
  end loop;
  -- Un seul moyen : toujours celui-là
  update public.suppliers set preferred_payment_provider = 'wave' where id = sa;
  update public.orders set payment_method = 'orange_money' where id = oid;
  perform tests.check(ezial_private.supplier_provider_for_order(sa, oid) = 'wave', 'Fournisseur « Wave seulement » : payé par Wave même si l''acheteur a payé par Orange Money');
  update public.suppliers set preferred_payment_provider = 'orange_money' where id = sa;
  perform tests.check(ezial_private.supplier_provider_for_order(sa, oid) = 'orange_money', 'Fournisseur « Orange Money seulement » : payé par Orange Money');
  update public.suppliers set preferred_payment_provider = null, auto_payments_enabled = false where id = sa;
  perform tests.check(ezial_private.supplier_provider_for_order(sa, oid) = 'manual', 'Sans moyen de paiement : à la main');
  -- Moyen de l'acheteur inconnu : Wave
  update public.suppliers set preferred_payment_provider = 'both' where id = sa;
  update public.orders set payment_method = 'paypal' where id = oid;
  perform tests.check(ezial_private.supplier_provider_for_order(sa, oid) = 'wave', 'Acheteur payé autrement (ex. PayPal) : Wave par défaut');
  -- Automatique : les deux moyens doivent être autorisés selon l'interrupteur du moyen
  update public.suppliers set payment_verified_at = now(), auto_payments_enabled = true where id = sa;
  perform tests.as_user(admin); perform public.admin_set_supplier_payment_switches(true, false, true); perform tests.as_system();
  perform tests.check(ezial_private.supplier_payout_auto_ok(sa, 'orange_money') and not ezial_private.supplier_payout_auto_ok(sa, 'wave'), '« Les deux » : automatique selon l''interrupteur de chaque moyen');
end $$;

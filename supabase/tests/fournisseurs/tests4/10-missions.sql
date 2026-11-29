-- PHASE 4 : mission anticipée, arrêts fournisseur, départ gardé, « en route vers le fournisseur »
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; drv uuid := '00000000-0000-4000-8000-0000000000aa'; other uuid := '00000000-0000-4000-8000-0000000000ab';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p3 uuid := '00000000-0000-4000-8000-0000000000e3'; p4 uuid := '00000000-0000-4000-8000-0000000000e4';
  v1 uuid := '00000000-0000-4000-8000-0000000000f1'; v3 uuid := '00000000-0000-4000-8000-0000000000f3'; v5 uuid := '00000000-0000-4000-8000-0000000000f5';
  sa uuid; sb uuid; r jsonb; oid uuid; rq1 uuid; rq2 uuid; mid uuid; st1 uuid; st2 uuid; e text; j jsonb; os_id uuid;
begin
  select id into sa from public.suppliers where lower(name) = 'dg fashion'; select id into sb from public.suppliers where lower(name) = 'diwaanu wakana';
  perform set_config('ezial.supplier_link', 'on', true);
  update public.product_suppliers set supplier_id = sa, supplier = 'Dg Fashion' where product_id in (p1, p3);
  update public.product_suppliers set supplier_id = sb, supplier = 'Diwaanu wakana' where product_id = p4;
  perform set_config('ezial.supplier_link', 'off', true);
  update public.suppliers set latitude = 14.7167, longitude = -17.45, address_text = 'Marché HLM', pickup_instructions = 'Stand 12', phone = '771112233', payment_phone = '779998877' where id = sa;
  update public.suppliers set latitude = 14.67, longitude = -17.43, address_text = 'Sandaga' where id = sb;

  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p3,'variantId',v3,'quantity',2), jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system(); oid := (r->'order'->>'id')::uuid;
  select id into rq1 from public.supplier_requests where order_id = oid and supplier_id = sa; select id into rq2 from public.supplier_requests where order_id = oid and supplier_id = sb;
  perform tests.check(not exists (select 1 from public.delivery_missions where order_id = oid), 'Avant confirmation : aucune mission');
  -- Un seul fournisseur confirmé : pas de mission
  perform tests.as_user(admin); perform public.admin_supplier_request_confirm(rq1, 'demain 10h', null); perform tests.as_system();
  perform tests.check(not exists (select 1 from public.delivery_missions where order_id = oid), 'Un fournisseur sur deux confirmé : pas de mission');
  -- Le second confirme : mission anticipée
  perform tests.as_user(admin); perform public.admin_supplier_request_confirm(rq2, 'demain 11h', null); perform tests.as_system();
  select id into mid from public.delivery_missions where order_id = oid;
  perform tests.check(mid is not null and (select status = 'available' from public.delivery_missions where id = mid), 'Tous les fournisseurs confirmés : mission créée, statut « disponible »');
  perform tests.check((select count(*) from public.supplier_pickup_stops where mission_id = mid) = 2 and (select count(*) from public.delivery_stops where mission_id = mid) >= 1, 'Un arrêt par fournisseur et un par boutique livrée');
  perform tests.check((select count(*) from public.delivery_missions where order_id = oid) = 1, 'Une seule mission par commande');
  -- Réaffirmer la confirmation ne crée pas de doublon
  perform tests.as_user(admin); perform public.admin_supplier_request_confirm(rq1, 'demain 10h30', null); perform tests.as_system();
  perform tests.check((select count(*) from public.delivery_missions where order_id = oid) = 1 and (select count(*) from public.supplier_pickup_stops where mission_id = mid) = 2, 'Pas de doublon de mission ni d''arrêts');
  select id into st1 from public.supplier_pickup_stops where mission_id = mid and supplier_id = sa; select id into st2 from public.supplier_pickup_stops where mission_id = mid and supplier_id = sb;
  -- Accès : non attribué, autre livreur, client
  perform tests.as_user(drv);
  e := tests.err(format('select public.driver_mission_supplier_stops(%L)', mid)); perform tests.check(e like '%Accès refusé%', 'Livreur non attribué : aucun accès à l''adresse du fournisseur');
  perform tests.as_user(cust);
  e := tests.err(format('select public.driver_supplier_stop_en_route(%L)', st1)); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas démarrer un arrêt');
  perform tests.as_system();
  update public.delivery_missions set status = 'accepted', driver_id = drv where id = mid;
  perform tests.as_user(other);
  e := tests.err(format('select public.driver_supplier_stop_en_route(%L)', st1)); perform tests.check(e like '%Accès refusé%', 'Un autre livreur ne peut pas toucher cet arrêt');
  perform tests.as_user(drv);
  j := public.driver_mission_supplier_stops(mid);
  perform tests.check(jsonb_array_length(j) = 2 and j->0->>'address' is not null and j->0->>'slotText' is not null and j->0->'items' is not null, 'Livreur attribué : adresse, créneau et articles visibles');
  perform tests.check(j::text !~* 'unit_cost|line_cost|payment_phone|779998877|cost|prix' , 'Aucun coût, montant dû ni numéro de paiement exposé au livreur');
  -- Collecte avant « en route » refusée ; ordre des statuts
  e := tests.err(format('select public.driver_supplier_stop_picked_up(%L)', st1)); perform tests.check(e like '%Indiquez d''abord%', 'Collecte impossible avant « en route vers le fournisseur »');
  j := public.driver_supplier_stop_en_route(st1); perform tests.check(j->>'status' = 'en_route', 'Statut explicite « en route vers le fournisseur »');
  j := public.driver_supplier_stop_en_route(st1); perform tests.check((j->>'alreadyDone')::boolean, 'Idempotent : second appel sans effet');
  perform tests.as_system();
  perform tests.check((select en_route_at is not null from public.supplier_pickup_stops where id = st1), 'Heure « en route » enregistrée par le serveur');
  -- Départ refusé tant que tout n'est pas collecté / prêt
  perform tests.as_user(drv);
  perform public.driver_supplier_stop_picked_up(st1);
  e := tests.err(format('update public.delivery_missions set status = ''out_for_delivery'' where id = %L', mid)); perform tests.check(e like '%fournisseurs doivent d''abord%', 'Départ refusé : un fournisseur n''est pas encore collecté');
  perform public.driver_supplier_stop_en_route(st2); perform public.driver_supplier_stop_picked_up(st2);
  e := tests.err(format('update public.delivery_missions set status = ''out_for_delivery'' where id = %L', mid)); perform tests.check(e like '%pas encore prêtes%', 'Départ refusé : toutes les parts de la commande ne sont pas prêtes');
  perform tests.as_system();
  update public.order_shops set status = 'ready' where order_id = oid and fulfillment_type = 'delivery' and status <> 'cancelled';
  perform tests.as_user(drv);
  e := tests.err(format('update public.delivery_missions set status = ''out_for_delivery'' where id = %L', mid)); perform tests.check(e = 'aucune erreur', 'Tout collecté et prêt : le départ est autorisé');
  perform tests.as_system();
  -- Commande sans fournisseur : comportement d'avant, sans arrêt ni garde
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId','00000000-0000-4000-8000-0000000000e2','variantId','00000000-0000-4000-8000-0000000000f2','quantity',1))));
  perform tests.as_system();
  perform tests.check(not exists (select 1 from public.delivery_missions where order_id = (r->'order'->>'id')::uuid), 'Commande sans fournisseur : aucune mission anticipée (comportement inchangé)');
  insert into public.delivery_missions (order_id, status, driver_earning) values ((r->'order'->>'id')::uuid, 'accepted', 0) returning id into mid;
  update public.delivery_missions set status = 'out_for_delivery' where id = mid;
  perform tests.check((select status = 'out_for_delivery' from public.delivery_missions where id = mid), 'Mission sans arrêt fournisseur : départ non gardé (inchangé)');
end $$;

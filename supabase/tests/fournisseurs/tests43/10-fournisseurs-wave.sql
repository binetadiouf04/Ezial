-- Fournisseurs versés comme les vendeurs : dès que la partie Ezial Boutique est prête et payée (docs/sql/wave-2-versements.sql).
select tests.reset();
create table if not exists tests.q43_supplier as select * from public.suppliers where id = (select supplier_id from public.product_suppliers where product_id = '00000000-0000-4000-8000-0000000000e1');
truncate public.supplier_payout_events, public.supplier_payouts cascade;
do $$
declare b1 uuid := '00000000-0000-4000-8000-0000000000b1';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; v1 uuid := '00000000-0000-4000-8000-0000000000f1';
  su uuid; oid uuid; osid uuid; oi uuid; ol uuid; rq uuid; n int; sp public.supplier_payouts;
begin
  update public.payment_settings set collections_enabled = true;
  -- Produit vendu par Ezial Boutique : coût fournisseur 3 000 ; fournisseur payé par Wave, numéro vérifié (fiche restaurée en fin de test)
  su := (select supplier_id from public.product_suppliers where product_id = p1);
  insert into public.supplier_product_costs (product_id, variant_id, unit_cost) values (p1, v1, 3000);
  update public.suppliers set preferred_payment_provider = 'wave', payment_phone = '+221781112233', payment_beneficiary_name = 'Q43 Bénéficiaire',
    payment_verified_at = now(), auto_payments_enabled = true, is_active = true where id = su;
  insert into public.orders (customer_id, payment_method, first_name) values ('00000000-0000-4000-8000-0000000000c1', 'wave', 'Q43') returning id into oid;
  insert into public.order_items (order_id, product_id, variant_id, quantity, unit_price) values (oid, p1, v1, 2, 5000) returning id into oi;
  select id into ol from public.order_supplier_lines where order_item_id = oi;
  perform tests.check((select line_cost from public.order_supplier_lines where id = ol) = 6000, 'Coût fournisseur copié et figé dans la commande (2 × 3 000)');
  insert into public.order_shops (order_id, shop_id, fulfillment_type, status, subtotal, commission_amount, net_amount)
    values (oid, b1, 'delivery', 'preparing', 10000, 0, 10000) returning id into osid;
  update public.orders set payment_status = 'paid' where id = oid;
  insert into public.payment_transactions (order_id, provider, status, amount, idempotency_key) values (oid, 'wave', 'confirmed', 10000, 'pt-' || oid);
  -- Demande au fournisseur créée par la base, confirmée par le fournisseur
  select request_id into rq from public.supplier_request_lines where order_supplier_line_id = ol;
  if rq is null then
    insert into public.supplier_requests (order_id, supplier_id, reference, supplier_name) values (oid, su, 'Q43-REQ', 'Q43 Grossiste') returning id into rq;
    insert into public.supplier_request_lines (request_id, order_supplier_line_id) values (rq, ol);
  end if;
  update public.supplier_requests set status = 'confirmed', confirmed_at = now() where id = rq;

  -- Réglage « fournisseurs dès prête » éteint (état de la migration) : comportement de production inchangé
  update public.order_shops set status = 'ready' where id = osid;
  perform tests.check(not exists (select 1 from public.supplier_payouts), 'Réglage éteint : partie prête sans livreur en route, aucun versement fournisseur (inchangé)');
  update public.order_shops set status = 'preparing' where id = osid;

  -- Allumé : partie Ezial Boutique prête et payée → versement du coût fournisseur figé, numéro du fournisseur en base
  update public.supplier_automation_settings set payout_at_ready = true, wave_payouts_enabled = true;
  perform tests.check((select wave_payouts_enabled_at is not null from public.supplier_automation_settings where id), 'Fournisseurs : date d''allumage Wave enregistrée');
  update public.order_shops set status = 'ready' where id = osid;
  select * into sp from public.supplier_payouts where supplier_request_id = rq;
  perform tests.check(sp.id is not null and sp.amount = 6000 and sp.provider = 'wave' and sp.recipient_phone = '+221781112233' and sp.status = 'authorized',
    'Partie Ezial Boutique prête et payée : versement fournisseur de 6 000 FCFA (coût figé), numéro du fournisseur, autorisé');
  -- Double « Prête » : pas de second versement
  update public.order_shops set status = 'preparing' where id = osid;
  update public.order_shops set status = 'ready' where id = osid;
  perform tests.check((select count(*) from public.supplier_payouts where supplier_request_id = rq) = 1, 'Double « Prête » : un seul versement fournisseur');
  -- Même file et mêmes garanties que les vendeurs : réservé une fois (SKIP LOCKED)
  select count(*) into n from public.supplier_payout_claim(array['wave'], 5);
  perform tests.check(n = 1, 'File : versement fournisseur réservé pour Wave');
  select count(*) into n from public.supplier_payout_claim(array['wave'], 5);
  perform tests.check(n = 0, 'Second passage simultané : rien à reprendre');

  -- Pas de rétroactivité : un versement autorisé AVANT l'allumage Wave n'est pas pris
  update public.supplier_payouts set status = 'authorized', created_at = now() - interval '2 days', authorized_at = now() - interval '2 days', attempts = 0 where id = sp.id;
  select count(*) into n from public.supplier_payout_claim(array['wave'], 5);
  perform tests.check(n = 0, 'Fournisseur : versement autorisé avant l''allumage Wave jamais envoyé automatiquement');
  update public.supplier_automation_settings set wave_payouts_enabled = false;
  perform tests.check((select wave_payouts_enabled_at is null from public.supplier_automation_settings where id), 'Extinction : date effacée');
end $$;
truncate public.supplier_payout_events, public.supplier_payouts cascade;
delete from public.supplier_product_costs where product_id = '00000000-0000-4000-8000-0000000000e1';
truncate public.orders cascade;
update public.suppliers s set preferred_payment_provider = b.preferred_payment_provider, payment_phone = b.payment_phone, payment_beneficiary_name = b.payment_beneficiary_name,
  payment_verified_at = b.payment_verified_at, auto_payments_enabled = b.auto_payments_enabled, is_active = b.is_active from tests.q43_supplier b where s.id = b.id;
drop table tests.q43_supplier;
update public.supplier_automation_settings set payout_at_ready = false, wave_payouts_enabled = false;
update public.payment_settings set collections_enabled = false;

-- E-mails automatiques de commande (docs/sql/courriels-commande.sql) : confirmation + facture, livraison, colis GP expédié.
select tests.reset();
delete from public.email_outbox;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; sh uuid; o1 uuid; o2 uuid; o3 uuid; n int; r record; city uuid; ctry text;
begin
  select id into sh from public.shops limit 1;
  -- Commande à domicile : confirmée au paiement
  insert into public.orders (customer_id, order_number, payment_method, payment_status, status, fulfillment_type, first_name, email, delivery_address, neighborhood,
    products_subtotal, delivery_fee, delivery_discount, total_amount)
  values (cust, 'EZI-Q56-0001', 'orange_money', 'pending', 'confirmed', 'delivery', 'Awa', 'awa.q56@example.com', 'Rue 10, villa 4', 'Mermoz', 10000, 1500, 0, 11500) returning id into o1;
  insert into public.order_items (order_id, shop_id, product_name, quantity, unit_price, line_total, selected_options)
  values (o1, sh, 'Robe <test> & co', 2, 5000, 10000, '{"Taille":"M","Couleur":"Rouge"}'::jsonb);
  perform tests.check(not exists (select 1 from public.email_outbox where order_id = o1), 'Commande en attente de paiement : aucun e-mail');
  update public.orders set payment_status = 'paid' where id = o1;
  select * into r from public.email_outbox where order_id = o1 and kind = 'order_confirmed';
  perform tests.check(r.id is not null and r.to_email = 'awa.q56@example.com' and r.subject like '%EZI-Q56-0001%facture%', 'Paiement reçu : e-mail de confirmation avec facture mis en file');
  perform tests.check(r.html_body like '%Robe &lt;test&gt; &amp; co%' and r.html_body like '%Taille : M%' and r.html_body like '%Total payé%', 'Facture : article échappé (HTML), options, total');
  perform tests.check(r.text_body like '%TOTAL PAYÉ : %' and r.text_body like '%Rue 10, villa 4%' and r.text_body like '%Orange Money%', 'Version texte : total, adresse de livraison, moyen de paiement');
  perform tests.check(r.html_body not like '%Remise%', 'Sans remise : pas de ligne Remise');
  update public.orders set payment_status = 'paid', delivery_notes = 'x' where id = o1;
  update public.orders set status = 'preparing' where id = o1;
  perform tests.check((select count(*) from public.email_outbox where order_id = o1 and kind = 'order_confirmed') = 1, 'Aucun doublon de confirmation');
  update public.orders set status = 'delivered' where id = o1;
  perform tests.check((select count(*) from public.email_outbox where order_id = o1 and kind = 'order_delivered') = 1, 'Commande livrée : e-mail de livraison');
  update public.orders set status = 'picked_up' where id = o1;
  perform tests.check((select count(*) from public.email_outbox where order_id = o1 and kind = 'order_delivered') = 1, 'Aucun doublon de livraison');

  -- Remise : ligne affichée
  insert into public.orders (customer_id, order_number, payment_method, payment_status, status, fulfillment_type, first_name, email, products_subtotal, delivery_fee, delivery_discount, total_amount, delivery_address)
  values (cust, 'EZI-Q56-0002', 'orange_money', 'pending', 'confirmed', 'delivery', 'Awa', 'awa.q56@example.com', 10000, 1500, 1500, 9000, 'Rue 1') returning id into o2;
  update public.orders set payment_status = 'paid' where id = o2;
  perform tests.check((select html_body like '%Remise%' and html_body like '%Offerte%' from public.email_outbox where order_id = o2 and kind = 'order_confirmed'), 'Remise et livraison offerte affichées');

  -- Adresse e-mail invalide : jamais bloquant, aucun e-mail
  insert into public.orders (customer_id, order_number, payment_method, payment_status, status, fulfillment_type, first_name, email, products_subtotal, delivery_fee, total_amount)
  values (null, 'EZI-Q56-0003', 'orange_money', 'pending', 'confirmed', 'delivery', 'X', 'pas-une-adresse', 1000, 500, 1500) returning id into o3;
  update public.orders set payment_status = 'paid' where id = o3;
  perform tests.check((select payment_status from public.orders where id = o3) = 'paid' and not exists (select 1 from public.email_outbox where order_id = o3), 'Adresse invalide : le paiement passe, aucun e-mail');

  -- Colis GP expédié
  select ci.id, ci.country_code into city, ctry from public.intl_cities ci limit 1;
  if city is not null then
    insert into public.international_shipments (order_id, country_code, city_id, recipient_name, recipient_phone, fee_eur, fee_xof, min_days, max_days, status, buyer_country)
    values (o2, ctry, city, 'Awa Diop', '+33612340000', 10, 6500, 3, 7, 'collecting', ctry);
    update public.international_shipments set status = 'in_transit' where order_id = o2;
    perform tests.check((select count(*) from public.email_outbox where order_id = o2 and kind = 'intl_shipped') = 1, 'Colis GP expédié : e-mail « votre colis est parti »');
    update public.international_shipments set status = 'available' where order_id = o2;
    update public.international_shipments set status = 'in_transit' where order_id = o2;
    perform tests.check((select count(*) from public.email_outbox where order_id = o2 and kind = 'intl_shipped') = 1, 'Colis GP : aucun doublon d''expédition');
    update public.orders set status = 'delivered' where id = o2;
    perform tests.check(not exists (select 1 from public.email_outbox where order_id = o2 and kind = 'order_delivered'), 'Commande GP : pas d''e-mail « livrée » (expédition et arrivée suffisent)');
  end if;
end $$;
delete from public.email_outbox;
select tests.reset();

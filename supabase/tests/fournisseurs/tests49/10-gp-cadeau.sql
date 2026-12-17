-- Retrait GP : le cadeau est enregistré (docs/sql/gp-cadeau.sql).
select tests.reset();
insert into public.payment_testers (user_id) values ('00000000-0000-4000-8000-0000000000c1') on conflict do nothing;
update public.products set category = 'vetements', subcategory = 'femme', status = 'active' where id = '00000000-0000-4000-8000-0000000000e1';
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1';
  e1 uuid := '00000000-0000-4000-8000-0000000000e1'; f1 uuid := '00000000-0000-4000-8000-0000000000f1';
  mtl uuid; partner uuid; base jsonb; r jsonb; o uuid; o2 uuid;
begin
  select id into mtl from public.intl_cities where country_code = 'CA' and name = 'Montréal';
  select id into partner from public.intl_partners where active order by name limit 1;
  update public.intl_countries set enabled = true, min_days = coalesce(min_days, 5), max_days = coalesce(max_days, 10) where code = 'CA';
  update public.intl_cities set enabled = true, partner_id = coalesce(partner_id, partner), customer_rate_per_kg = coalesce(customer_rate_per_kg, 10),
    supplier_rate_per_kg = coalesce(supplier_rate_per_kg, 10) where id = mtl;
  perform tests.as_user(cust);
  base := jsonb_build_object('firstName', 'Awa', 'lastName', 'Diop', 'phone', '+15145550123', 'email', 'awa.ca@example.com', 'recipientName', 'Awa Diop', 'recipientPhone', '+15145550123',
    'cityId', mtl, 'items', jsonb_build_array(jsonb_build_object('productId', e1, 'variantId', f1, 'quantity', 1)));
  r := public.create_international_order(base || jsonb_build_object('isGift', true, 'giftRecipientName', 'Fatou Ba', 'giftRecipientPhone', '+15145550999', 'giftMessage', 'Joyeux anniversaire', 'giftShowBuyerName', true));
  o := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select is_gift and gift_recipient_name = 'Fatou Ba' and gift_recipient_phone = '+15145550999' and gift_message = 'Joyeux anniversaire' and gift_show_buyer_name from public.orders where id = o),
    'Retrait GP : cadeau enregistré (destinataire, téléphone, message, nom affiché)');
  perform tests.as_user(cust);
  r := public.create_international_order(base);
  o2 := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  perform tests.check((select not coalesce(is_gift, false) from public.orders where id = o2), 'Retrait GP sans cadeau : inchangé');
end $$;

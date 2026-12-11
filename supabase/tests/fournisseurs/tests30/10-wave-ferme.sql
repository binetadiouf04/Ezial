-- Wave refusé tant qu'il n'est pas activé (docs/sql/wave-refus-tant-que-inactif.sql).
-- Le déclencheur agit à l'insertion de toute commande : testé par insertion directe.
select tests.reset();
update public.payment_settings set collections_enabled = false, orange_money_enabled = true where id;
delete from public.payment_testers;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; e text; o public.orders; m jsonb; v_id uuid;
begin
  e := tests.err(format('insert into public.orders (customer_id, payment_method, first_name) values (%L, ''wave'', ''Awa'')', cust));
  perform tests.check(e like '%Wave n''est pas encore disponible%', 'Wave fermé : commande Wave refusée avec un message clair');

  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'orange_money', 'Awa') returning id into v_id;
  select * into o from public.orders where id = v_id;
  perform tests.check(o.payment_required, 'Wave fermé : Orange Money toujours accepté et « à payer »');

  perform tests.as_user(cust);
  m := public.payment_methods_open();
  perform tests.as_system();
  perform tests.check((m->>'wave')::boolean = false and (m->>'orangeMoney')::boolean, 'Moyens ouverts : Wave fermé, Orange Money ouvert');

  insert into public.payment_testers (user_id) values (cust);
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'wave', 'Awa') returning id into v_id;
  select * into o from public.orders where id = v_id;
  perform tests.check(o.payment_required and o.payment_deadline is not null, 'Testeur : commande Wave acceptée et « à payer »');
  delete from public.payment_testers;

  update public.payment_settings set collections_enabled = true where id;
  insert into public.orders (customer_id, payment_method, first_name) values (cust, 'wave', 'Awa') returning id into v_id;
  select * into o from public.orders where id = v_id;
  perform tests.check(o.payment_required, 'Wave activé : commande Wave acceptée et « à payer »');
  update public.payment_settings set collections_enabled = false where id;
  delete from public.orders where id in (select id from public.orders where first_name = 'Awa' and customer_id = cust and created_at > now() - interval '1 minute');
end $$;

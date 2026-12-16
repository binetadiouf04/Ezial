-- Wave : testeurs, commande « à payer », rapprochement (docs/sql/wave-testeurs-encaissement.sql).
select tests.reset();
update public.payment_settings set collections_enabled = false, orange_money_enabled = true where id;
delete from public.payment_testers;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; c2 uuid := '00000000-0000-4000-8000-0000000000c2';
  oid uuid; oid2 uuid; e text; t public.payment_transactions; n int;
begin
  -- Commande Wave d'un testeur (« à payer »)
  insert into public.payment_testers (user_id) values (cust);
  insert into public.orders (customer_id, payment_method, first_name, total_amount) values (cust, 'wave', 'Awa', 25) returning id into oid;
  perform tests.check((select payment_required from public.orders where id = oid), 'Commande Wave d''un testeur : « à payer »');
  t := public.payments_create_transaction(oid, 'wave', cust);
  perform tests.check(t.provider = 'wave' and t.status = 'initiated' and t.amount = 25, 'Testeur : transaction Wave créée interrupteur éteint, commande « à payer »');
  -- Pas de session Wave encore (provider_reference vide) : pas de rapprochement
  perform tests.check((select count(*) from public.payments_reconcile_candidates_wave(10)) = 0, 'Rapprochement Wave : sans session créée, rien à vérifier');
  update public.payment_transactions set provider_reference = 'cos-test-1234567890123' where id = t.id;
  select count(*) into n from public.payments_reconcile_candidates_wave(10);
  perform tests.check(n = 1, 'Rapprochement Wave : une tentative avec session est à vérifier');
  perform tests.check((select count(*) from public.payments_reconcile_candidates(10)) = 0, 'Rapprochement Orange Money : inchangé, ne voit pas Wave');
  delete from public.payment_testers;

  -- Hors testeur : refusé comme avant (la commande Wave a été créée quand le compte était testeur)
  insert into public.payment_testers (user_id) values (c2);
  insert into public.orders (customer_id, payment_method, first_name, total_amount) values (c2, 'wave', 'Fatou', 25) returning id into oid2;
  delete from public.payment_testers;
  e := tests.err(format('select public.payments_create_transaction(%L, ''wave'', %L)', oid2, c2));
  perform tests.check(e like '%activation%', 'Hors testeur : Wave refusé interrupteur éteint (message d''activation)');

  -- Interrupteur allumé : Wave accepté pour un client
  update public.payment_settings set collections_enabled = true where id;
  t := public.payments_create_transaction(oid2, 'wave', c2);
  perform tests.check(t.provider = 'wave', 'Interrupteur Wave allumé : un client paie sa commande Wave « à payer »');
  -- Une commande carte n'est jamais payable par Wave (règle inchangée, vue aussi par tests10)
  update public.orders set payment_method = 'card' where id = oid2;
  e := tests.err(format('select public.payments_create_transaction(%L, ''wave'', %L)', oid2, c2));
  perform tests.check(e <> 'aucune erreur', 'Une commande carte ne peut pas être payée par Wave');
  update public.payment_settings set collections_enabled = false where id;
end $$;

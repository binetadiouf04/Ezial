-- Abonnement : montant de test réservé à un compte testeur, Wave ouvert aux testeurs (docs/sql/abonnement-test-testeurs.sql).
select tests.reset_abo();
select tests.put('z1', to_jsonb(tests.mkshop()));
select tests.put('z2', to_jsonb(tests.mkshop()));
do $$
declare s uuid := tests.getid('z1'); o uuid := tests.getid('z2'); d1 uuid := '00000000-0000-4000-8000-0000000000d1';
  a public.subscription_payment_attempts; b public.subscription_payment_attempts; e text; r text; sb public.seller_subscriptions;
begin
  delete from public.payment_testers where user_id = d1;
  update public.payment_settings set collections_enabled = false;
  -- Non testeur : Wave fermé, montant normal
  e := tests.err(format('select public.subscription_payments_create_attempt(%L, ''quarterly'', ''wave'', %L)', s, d1));
  perform tests.check(e like '%en cours d''activation%', 'Non testeur : Wave fermé pour les abonnements');
  -- Testeur sans montant de test : Wave ouvert, 6 000 FCFA
  insert into public.payment_testers (user_id, note) values (d1, 'test') on conflict (user_id) do update set subscription_test_amount = null;
  a := public.subscription_payments_create_attempt(s, 'quarterly', 'wave', d1);
  perform tests.check(a.provider = 'wave' and a.amount = 6000, 'Testeur sans montant de test : Wave ouvert, 6 000 FCFA');
  delete from public.subscription_payment_attempts;
  -- Testeur avec montant de test : 25 FCFA
  update public.payment_testers set subscription_test_amount = 25 where user_id = d1;
  a := public.subscription_payments_create_attempt(s, 'quarterly', 'wave', d1);
  perform tests.check(a.amount = 25 and a.billing_period = 'quarterly', 'Testeur avec montant de test : 25 FCFA calculés par la base');
  perform tests.check((public.subscription_payments_create_attempt(s, 'quarterly', 'wave', d1)).id = a.id, 'Tentative de test réutilisée');
  perform public.subscription_payments_set_pending(a.id, 'cos-TEST25', 'https://pay.wave.com/c/cos-TEST25', now() + interval '30 minutes');
  r := tests.verify(a.id, 'confirmed', 600, 'T1');
  perform tests.check(r = 'confirm:amount_mismatch' and (tests.sub(s)).plan is null, 'Montant confirmé incorrect : refusé, aucune activation');
  update public.subscription_payment_attempts set provider_closed_at = null where id = a.id;
  r := tests.verify(a.id, 'confirmed', 25, 'TWAVE25');
  sb := tests.sub(s);
  perform tests.check(r = 'confirm:confirmed' and sb.plan = 'pro' and tests.near(sb.pro_until, now() + interval '1 day'), 'Test confirmé : Ezial Plus actif 1 jour (' || r || ')');
  perform tests.check(tests.n_payments(s) = 0 and coalesce(sb.premium_paid_ever, false) = false, 'Test : aucune ligne d''historique, premium_paid_ever inchangé');
  perform tests.check((select message from public.admin_notifications where shop_id = s and type = 'subscription_payment_confirmed') like '%TEST%', 'Administration : message « TEST »');
  r := tests.verify(a.id, 'confirmed', 25, 'TWAVE25');
  perform tests.check(r = 'confirm:already_confirmed' and tests.n_notif(s, 'subscription_confirmed') = 1, 'Rejeu : une seule activation');
  -- Le même compte peut toujours confirmer un paiement au prix normal (6 000) : tentative créée avant le montant de test
  update public.payment_testers set subscription_test_amount = null where user_id = d1;
  b := public.subscription_payments_create_attempt(o, 'annual', 'wave', d1);
  r := tests.verify(b.id, 'confirmed', 20000, 'TANNUEL');
  perform tests.check(r = 'confirm:confirmed' and tests.n_payments(o) = 1 and (tests.sub(o)).billing_period = 'annual', 'Sans montant de test : paiement annuel normal, historique écrit');
  -- Contrainte : montant de test hors 25–100 refusé
  e := tests.err(format('update public.payment_testers set subscription_test_amount = 5000 where user_id = %L', d1));
  perform tests.check(e like '%payment_testers_subscription_test_amount_check%', 'Montant de test limité à 25–100 FCFA');
end $$;

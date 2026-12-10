-- CODE DE TEST INTERNE (promotions-4-code-test.sql) : articles à 500 FCFA l'unité, livraison offerte, comptes de test seulement.
-- Rappel du banc : Robe e1 10 000, Parfum e5 3 333 (boutique officielle), Jupe e4 en promotion produit à 6 000. Livraison 1 500.
select tests.reset_promo();
delete from public.payment_testers;
insert into public.payment_testers (user_id) values (tests.uid('c1'));
do $$
declare o jsonb; oid uuid; c1 uuid := tests.uid('c1'); c2 uuid := tests.uid('c2'); msg text; pv jsonb;
begin
  perform tests.new_promo('TEST500', 'test_price', 500);
  -- Compte de test : 2 robes + 1 parfum -> 3 articles à 500 = 1 500 ; livraison 1 500 calculée puis offerte
  o := tests.buy_code(c1, jsonb_build_array(tests.it('1', 2), tests.it('5')), 'test500');
  oid := (o->>'id')::uuid;
  perform tests.check((o->>'products_subtotal')::int = 23333 and (o->>'promo_discount')::int = 23333 - 1500,
    'Code test : 2 robes + 1 parfum -> chaque article à 500 FCFA (réduction ' || (o->>'promo_discount') || ')');
  perform tests.check((o->>'delivery_fee')::int = 1500 and (o->>'delivery_discount')::int = 1500,
    'Code test : prix de livraison calculé (1 500) puis entièrement offert');
  perform tests.check((o->>'total_amount')::int = 1500 and tests.total_ok(oid), 'Code test : total 1 500 FCFA (3 × 500), formule respectée');
  perform tests.check(tests.sale(oid, '1') = '{"gross": 20000, "commission": 2000, "net": 18000}', 'Code test : vente de la boutique intacte (réduction payée par Ezial)');
  -- Promotion produit en cours : 500 aussi
  o := tests.buy_code(c1, jsonb_build_array(tests.it('4')), 'TEST500');
  perform tests.check((o->>'total_amount')::int = 500, 'Code test : article déjà en promotion -> 500 aussi');
  -- Article moins cher que 500 : jamais de réduction négative (simulé par une valeur haute)
  perform tests.new_promo('TEST9000', 'test_price', 9000);
  o := tests.buy_code(c1, jsonb_build_array(tests.it('5')), 'TEST9000');
  perform tests.check((o->>'promo_discount')::int = 0 and (o->>'total_amount')::int = 3333, 'Code test : article moins cher que le prix fixé -> aucune réduction produit, livraison offerte');
  -- Utilisable plusieurs fois
  perform tests.check((tests.promo('TEST500')->>'uses_count')::int = 2, 'Code test : utilisable plusieurs fois par le compte de test');
  -- Autre client : refusé
  msg := tests.try_buy_msg(c2, jsonb_build_array(tests.it('1')), '{"promoCode": "TEST500"}');
  perform tests.check(msg = 'Code promo invalide.', 'Code test : refusé à un client qui n''est pas compte de test (« ' || coalesce(msg, '') || ' »)');
  -- Aperçu au checkout pour le compte de test
  perform tests.as_user(c1);
  pv := public.promotions_preview(jsonb_build_object('promoCode', 'TEST500', 'deliveryFeeEstimate', 1500,
          'items', jsonb_build_array(tests.it('1', 2), tests.it('5'))));
  perform tests.as_system();
  perform tests.check((pv->>'valid')::boolean and (pv->'applied'->>'productDiscount')::int = 21833 and (pv->'applied'->>'deliveryDiscount')::int = 1500,
    'Code test : aperçu au checkout identique à la commande (21 833 + livraison 1 500)');
  perform tests.as_user(c2);
  pv := public.promotions_preview(jsonb_build_object('promoCode', 'TEST500', 'items', jsonb_build_array(tests.it('1'))));
  perform tests.as_system();
  perform tests.check(not (pv->>'valid')::boolean, 'Code test : aperçu refusé à un autre client');
  -- Jamais proposé comme offre publique ni automatique
  perform tests.check(not exists (select 1 from public.public_active_promotions() x where x.kind = 'test_price'), 'Code test : jamais affiché comme offre publique');
end $$;
delete from public.payment_testers;

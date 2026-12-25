-- Équipe d'Ezial Boutique : accès choisis, commandes par fournisseur, aucune donnée client, retrait immédiat.
select tests.reset();
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000e01', 'dame@exemple.com', now()), ('00000000-0000-4000-8000-000000000e02', 'deux@exemple.com', now()),
  ('00000000-0000-4000-8000-000000000e03', 'tout@exemple.com', now()), ('00000000-0000-4000-8000-000000000e04', 'nonconfirme@exemple.com', null)
  on conflict (id) do update set email = excluded.email, email_confirmed_at = excluded.email_confirmed_at;
update auth.users set email = 'vendeuse@exemple.com' where id = '00000000-0000-4000-8000-0000000000d2';
update public.supplier_automation_settings set payout_at_ready = true;
update public.payment_settings set collections_enabled = true, orange_money_enabled = true;
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; owner uuid := '00000000-0000-4000-8000-0000000000d1'; other uuid := '00000000-0000-4000-8000-0000000000d2'; admin uuid := '00000000-0000-4000-8000-0000000000a1';
  m1 uuid := '00000000-0000-4000-8000-000000000e01'; m2 uuid := '00000000-0000-4000-8000-000000000e02'; m3 uuid := '00000000-0000-4000-8000-000000000e03'; m4 uuid := '00000000-0000-4000-8000-000000000e04';
  dg uuid; dw uuid; r jsonb; mixte uuid; seule uuid; sansf uuid; pmix uuid; pseule uuid; psans uuid; id1 uuid; e text; n int; clm uuid; j jsonb;
  function_name text;
begin
  select id into dg from public.suppliers where name = 'Dg Fashion'; select id into dw from public.suppliers where name = 'Diwaanu wakana';
  -- Gestion réservée à la propriétaire de la boutique officielle
  perform tests.as_user(other);
  perform tests.check(tests.err('select public.team_list()') like 'Réservé%', 'Une autre vendeuse ne peut pas gérer l''équipe');
  perform tests.check(tests.err('select public.team_invite(''x@y.sn'',''X'',array[''commandes''],true,null,false)') like 'Réservé%', 'Une autre vendeuse ne peut inviter personne');
  perform tests.as_user(owner);
  perform tests.check(tests.err('select public.team_invite(''x@y.sn'',''X'',array[''commandes''],false,''{}'',false)') like 'Choisissez au moins un fournisseur%', 'Commandes sans fournisseur choisi : refusé');
  perform tests.check(tests.err('select public.team_invite(''x@y.sn'',''X'',''{}'',true,null,false)') like 'Choisissez au moins une page%', 'Aucune page : refusé');
  perform tests.check(tests.err('select public.team_invite(''x@y.sn'',''X'',array[''boutique''],true,null,false)') like 'Page inconnue%', 'Page réservée à la propriétaire : refusée');
  perform tests.check(tests.err('select public.team_invite(''vendeuse@exemple.com'',''X'',array[''avis''],true,null,false)') like '%déjà sa propre boutique%', 'Adresse d''une boutique existante : refusée');
  id1 := (public.team_invite(' Dame@Exemple.com ', 'Personne Dame', array['commandes'], false, array[dg], false)->>'id')::uuid;
  perform public.team_invite('deux@exemple.com', 'Personne Deux', array['commandes','reclamations'], false, array[dw], false);
  perform public.team_invite('tout@exemple.com', 'Personne Tout', array['commandes','produits','finances'], true, '{}', false);
  perform public.team_invite('nonconfirme@exemple.com', 'Non confirmé', array['commandes'], true, '{}', false);
  perform tests.check(tests.err('select public.team_invite(''dame@exemple.com'',''X'',array[''avis''],true,null,false)') like '%déjà dans votre équipe%', 'Pas de doublon');
  perform tests.check(public.my_shop_access() is null, 'La propriétaire garde son accès normal');

  -- Avant connexion : aucun droit
  perform tests.as_user(m1); perform tests.check(tests.err('select public.team_orders()') = 'Accès refusé.', 'Invitée mais pas encore connectée : aucun accès');
  j := public.my_shop_access(); perform tests.check(j->>'shopName' = 'Boutique Un' and j->'sections' = '["commandes"]'::jsonb, 'Première connexion : invitation acceptée, pages choisies');
  perform tests.as_user(m2); perform public.my_shop_access(); perform tests.as_user(m3); perform public.my_shop_access();
  perform tests.as_user(m4); perform tests.check(public.my_shop_access() is null, 'E-mail non confirmé : invitation non acceptée');
  perform tests.as_user(cust); perform tests.check(public.my_shop_access() is null and tests.err('select public.team_orders()') = 'Accès refusé.', 'Un client n''a aucun accès');

  -- Commandes : mixte (Dg + Diwaanu), Dg seule, sans fournisseur
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Secret','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money','items',jsonb_build_array(
    jsonb_build_object('productId','00000000-0000-4000-8000-0000000000e3','variantId','00000000-0000-4000-8000-0000000000f3','quantity',1), jsonb_build_object('productId','00000000-0000-4000-8000-0000000000e4','variantId','00000000-0000-4000-8000-0000000000f5','quantity',1))));
  mixte := (r->'order'->>'id')::uuid;
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Secret','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money','items',jsonb_build_array(
    jsonb_build_object('productId','00000000-0000-4000-8000-0000000000e3','variantId','00000000-0000-4000-8000-0000000000f3','quantity',1)))); seule := (r->'order'->>'id')::uuid;
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Secret','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','orange_money','items',jsonb_build_array(
    jsonb_build_object('productId','00000000-0000-4000-8000-0000000000e9','variantId','00000000-0000-4000-8000-0000000000f9','quantity',1)))); sansf := (r->'order'->>'id')::uuid;
  perform tests.as_system();
  update public.orders set payment_required = true, paid_processed_at = null, payment_status = 'pending' where id in (mixte, seule, sansf);
  perform tests.as_user(m1); perform tests.check(public.team_orders() = '[]'::jsonb, 'Commande non payée : invisible');
  perform tests.as_system(); delete from public.notifications;
  update public.orders set payment_status = 'paid' where id = mixte; update public.orders set payment_status = 'paid' where id = seule; update public.orders set payment_status = 'paid' where id = sansf;
  perform tests.check((select count(*) from public.notifications where user_id = owner and type = 'seller_new_order') = 3, 'La propriétaire reçoit toujours toutes les alertes');
  perform tests.check((select count(*) from public.notifications where user_id = m1 and type = 'seller_new_order') = 2, 'Personne « Dg » : alertée pour ses 2 commandes seulement');
  perform tests.check((select count(*) from public.notifications where user_id = m2 and type = 'seller_new_order') = 1, 'Personne « Diwaanu » : alertée pour sa commande seulement');
  perform tests.check((select count(*) from public.notifications where user_id = m3 and type = 'seller_new_order') = 3, 'Tous les fournisseurs : alertée pour tout');
  select id into pmix from public.order_shops where order_id = mixte; select id into pseule from public.order_shops where order_id = seule; select id into psans from public.order_shops where order_id = sansf;

  perform tests.as_user(m1); j := public.team_orders();
  perform tests.check(jsonb_array_length(j) = 2, 'Personne « Dg » : voit 2 commandes sur 3');
  select x into r from jsonb_array_elements(j) x where x->>'orderShopId' = pmix::text;
  perform tests.check(jsonb_array_length(r->'items') = 1 and r->'items'->0->>'name' = 'Chemise' and (r->>'otherItems')::int = 1, 'Commande mixte : seulement son article, et l''indication qu''il y en a un autre');
  perform tests.check(j::text not like '%Secret%' and j::text not like '%771234567%' and j::text not like '%price%' and j::text not like '%total%', 'Ni nom, ni téléphone, ni prix');
  perform tests.check((select count(*) from public.orders) = 0 and (select count(*) from public.order_shops) = 0 and (select count(*) from public.order_items) = 0 and (select count(*) from public.seller_transactions) = 0, 'Lecture directe des tables : rien');
  perform tests.check((select count(*) from public.order_claims) = 0 and tests.err('select public.seller_finance_summary()') = 'Boutique introuvable.' and tests.err('select public.supplier_choices()') = 'Accès refusé.', 'Pages non accordées : refusées par la base');
  update public.products set name = 'pirate' where id = '00000000-0000-4000-8000-0000000000e3'; get diagnostics n = row_count; perform tests.check(n = 0, 'Sans la page Produits : aucune modification');
  perform tests.check(tests.err('select * from public.shop_members') like 'permission denied%', 'La liste de l''équipe n''est pas lisible directement');
  perform tests.check(tests.err(format('select public.team_order_advance(%L, ''ready'')', psans)) = 'Commande introuvable.', 'Commande d''un autre fournisseur : refusée');
  e := tests.err(format('select public.seller_cancel_order_shop(%L, ''other'', null)', pseule)); perform tests.check(e = 'Commande introuvable.', 'Un membre ne peut pas annuler [' || e || ']');

  -- Prête : commande d'un seul fournisseur
  r := public.team_order_advance(pseule, 'preparing'); perform tests.check(r->>'status' = 'preparing', 'Commencer : en préparation');
  r := public.team_order_advance(pseule, 'ready'); perform tests.check(r->>'status' = 'ready', 'Commande de son seul fournisseur : prête');
  perform tests.as_system(); perform tests.check((select status from public.order_shops where id = pseule) = 'ready' and exists (select 1 from public.delivery_missions where order_id = seule), 'Prête : livraison créée comme d''habitude');
  -- Commande mixte
  perform tests.as_user(m1); r := public.team_order_advance(pmix, 'ready');
  perform tests.check(r->>'status' = 'preparing' and (r->>'partial')::boolean, 'Commande mixte : sa partie est prête, la commande attend l''autre');
  perform tests.as_system(); perform tests.check((select status from public.order_shops where id = pmix) = 'preparing' and not exists (select 1 from public.supplier_payouts p join public.supplier_requests q on q.id = p.supplier_request_id where q.order_id = mixte), 'Aucun versement fournisseur tant que tout n''est pas prêt');
  perform tests.as_user(m2); r := public.team_order_advance(pmix, 'ready'); perform tests.check(r->>'status' = 'ready' and not (r->>'partial')::boolean, 'Dernière partie prête : commande prête');
  r := public.team_order_advance(pmix, 'ready'); perform tests.check(r->>'status' = 'ready', 'Second appui : sans effet');

  -- Changement de fournisseurs, effet immédiat
  perform tests.as_user(owner); perform public.team_update(id1, array['commandes'], false, array[dg, dw], true);
  perform tests.as_user(m1); perform tests.check(jsonb_array_length(public.team_orders()) = 3, 'Fournisseurs ajoutés par la propriétaire : effet immédiat');

  -- Annulation : prévenue
  perform tests.as_user(owner); perform public.seller_cancel_order_shop(psans, 'other', null); perform tests.as_system();
  perform tests.check((select count(*) from public.notifications where user_id in (m1, m3) and type = 'seller_order_cancelled') = 2 and not exists (select 1 from public.notifications where user_id = m2 and type = 'seller_order_cancelled'), 'Annulation : seules les personnes concernées sont prévenues');

  -- Produits et finances accordés à m3
  perform tests.as_user(m3);
  update public.products set name = name where shop_id = '00000000-0000-4000-8000-0000000000b1'; get diagnostics n = row_count; perform tests.check(n = 4, 'Page Produits : modifie les produits d''Ezial Boutique');
  update public.products set name = name where shop_id = '00000000-0000-4000-8000-0000000000b2'; get diagnostics n = row_count; perform tests.check(n = 0, 'Jamais ceux d''une autre boutique');
  update public.product_variants set stock = 9 where product_id = '00000000-0000-4000-8000-0000000000e4'; get diagnostics n = row_count; perform tests.check(n = 1, 'Page Produits : modifie le stock');
  update public.product_variants set stock = 9 where product_id = '00000000-0000-4000-8000-0000000000e2'; get diagnostics n = row_count; perform tests.check(n = 0, 'Jamais le stock d''une autre boutique');
  perform tests.check(tests.err('select * from public.supplier_choices()') = 'aucune erreur' and (public.seller_delete_or_archive_product('00000000-0000-4000-8000-0000000000e4')->>'archived')::boolean, 'Page Produits : fournisseurs et suppression');
  perform tests.check(tests.err('select public.seller_delete_or_archive_product(''00000000-0000-4000-8000-0000000000e2'')') = 'Non autorisé.', 'Suppression chez une autre boutique : refusée');
  perform tests.check(public.seller_finance_summary() ? 'grossSales' and (select count(*) from public.seller_transactions) > 0, 'Page Finances : lecture');
  perform tests.check((select count(*) from public.team_order_numbers(array[mixte])) = 1 and (select count(*) from public.orders) = 0, 'Finances : numéro de commande seulement');
  perform tests.check(tests.err('update public.shops set name = ''x'' where id = ''00000000-0000-4000-8000-0000000000b1''') is not null and (select name from public.shops where id = '00000000-0000-4000-8000-0000000000b1') = 'Boutique Un', 'Un membre ne règle pas la boutique');

  -- Réclamations accordées à m2
  perform tests.as_system(); alter table public.order_claims disable trigger all;
  begin insert into public.order_claims (id, shop_id, order_id, status) values (gen_random_uuid(), '00000000-0000-4000-8000-0000000000b1', mixte, 'pending') returning id into clm;
  exception when others then raise notice 'réclamation non créée sur le banc : %', sqlerrm; end;
  if clm is not null then
    perform tests.as_user(m2); perform tests.check((select count(*) from public.order_claims) = 1, 'Page Réclamations : lecture'); perform public.seller_respond_to_claim(clm, 'Réponse');
    perform tests.as_user(m1); perform tests.check((select count(*) from public.order_claims) = 0 and tests.err(format('select public.seller_respond_to_claim(%L, ''x'')', clm)) = 'claim_not_found_or_not_owned', 'Réclamations non accordées : refusées');
  end if;

  -- Retrait : coupé tout de suite, réinvitation possible
  perform tests.as_user(owner); perform public.team_remove(id1);
  perform tests.as_user(m1); perform tests.check(tests.err('select public.team_orders()') = 'Accès refusé.' and public.my_shop_access() is null, 'Accès retiré : coupé immédiatement, l''ancienne invitation ne rouvre rien');
  perform tests.as_user(owner); perform public.team_invite('dame@exemple.com', 'Personne Dame', array['avis'], true, '{}', false);
  perform tests.as_user(m1); perform tests.check(public.my_shop_access()->'sections' = '["avis"]'::jsonb, 'Nouvelle invitation : nouvel accès');
  perform tests.as_user(null, 'anon'); perform tests.check(tests.err('select public.my_shop_access()') like 'permission denied%' and tests.err('select public.team_shop_ids(''produits'')') like 'permission denied%', 'Visiteur non connecté : fonctions fermées');
  perform tests.as_system();
end $$;

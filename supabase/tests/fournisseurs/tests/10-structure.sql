-- REPRISE DES FOURNISSEURS EXISTANTS, DROITS, CONTRAINTES
do $$
declare n integer; r record; e text;
  admin uuid := '00000000-0000-4000-8000-0000000000a1'; own uuid := '00000000-0000-4000-8000-0000000000d1'; other uuid := '00000000-0000-4000-8000-0000000000d2'; cust uuid := '00000000-0000-4000-8000-0000000000c1';
begin
  -- Reprise : 3 produits, 2 fournisseurs (casse ignorée), orthographe la plus fréquente, aucun produit sans fiche, aucune coordonnée inventée
  select count(*) into n from public.suppliers; perform tests.check(n = 2, 'Reprise : 2 fiches pour 3 produits (« Dg Fashion » et « DG Fashion » = un seul fournisseur), obtenu ' || n);
  perform tests.check((select count(*) from public.product_suppliers where supplier_id is null) = 0, 'Reprise : tous les produits sont rattachés à une fiche');
  perform tests.check((select count(*) from public.suppliers where phone is not null or whatsapp_phone is not null or address_text is not null or latitude is not null or payment_phone is not null or auto_payments_enabled) = 0, 'Reprise : aucune coordonnée ni paiement inventés, paiements automatiques éteints');
  perform tests.check((select count(*) from public.supplier_product_costs) = 0, 'Reprise : aucun prix fournisseur inventé');
  perform tests.check((select supplier from public.product_suppliers where product_id = '00000000-0000-4000-8000-0000000000e1') = 'Dg Fashion', 'Reprise : le nom affiché aux clients est inchangé');
  -- Droits : anon, client, vendeur non officiel : rien ; administration : tout
end $$;
do $$
declare t text; e text; own uuid := '00000000-0000-4000-8000-0000000000d1'; other uuid := '00000000-0000-4000-8000-0000000000d2'; cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; n integer;
begin
  perform tests.as_user(null, 'anon');
  foreach t in array array['suppliers', 'supplier_product_costs', 'order_supplier_lines'] loop
    e := tests.err('select count(*) from public.' || t); perform tests.check(e like '%permission denied%', 'Droits : anon ne lit pas ' || t || ' (' || e || ')');
  end loop;
  perform tests.as_system();
  foreach t in array array['suppliers', 'supplier_product_costs', 'order_supplier_lines'] loop
    perform tests.as_user(cust);
    execute 'select count(*) from public.' || t into n; perform tests.check(n = 0, 'Droits : un client ne voit aucune ligne de ' || t);
    perform tests.as_system(); perform tests.as_user(other);
    execute 'select count(*) from public.' || t into n; perform tests.check(n = 0, 'Droits : un vendeur non officiel ne voit aucune ligne de ' || t);
    perform tests.as_system(); perform tests.as_user(own);
    execute 'select count(*) from public.' || t into n; perform tests.check(n = 0, 'Droits : même la boutique officielle ne lit pas ' || t || ' directement');
    perform tests.as_system();
  end loop;
  perform tests.as_user(admin); select count(*) into n from public.suppliers; perform tests.check(n = 2, 'Droits : l''administration lit les fiches'); perform tests.as_system();
  perform tests.as_user(cust); e := tests.err('insert into public.suppliers (name) values (''Pirate'')'); perform tests.check(e like '%row-level security%', 'Droits : un client ne crée pas de fiche (' || e || ')'); perform tests.as_system();
  perform tests.as_user(own); e := tests.err('update public.suppliers set phone = ''771234567'''); perform tests.check(e = 'aucune erreur' and (select count(*) from public.suppliers where phone is not null) = 0, 'Droits : la boutique officielle ne modifie pas les fiches'); perform tests.as_system();
  perform tests.as_user(admin); e := tests.err('delete from public.suppliers'); perform tests.check(e like '%permission denied%', 'Droits : une fiche ne se supprime pas, elle se désactive (' || e || ')'); perform tests.as_system();
  -- Contraintes
  e := tests.err('insert into public.suppliers (name) values (''dg fashion'')'); perform tests.check(e like '%duplicate key%', 'Contrainte : pas de doublon de nom (casse ignorée)');
  e := tests.err('insert into public.suppliers (name) values (''Appelez 771234567890'')'); perform tests.check(e like '%suppliers_name_check%', 'Contrainte : pas de téléphone dans le nom');
  e := tests.err('insert into public.suppliers (name, latitude) values (''Sans longitude'', 14.7)'); perform tests.check(e like '%suppliers_geo_check%', 'Contrainte : GPS complet ou absent');
  e := tests.err('insert into public.suppliers (name, preferred_payment_provider) values (''Mauvais moyen'', ''paypal'')'); perform tests.check(e like '%suppliers_provider_check%', 'Contrainte : Wave ou Orange Money seulement');
  e := tests.err('insert into public.suppliers (name, auto_payments_enabled) values (''Auto incomplet'', true)'); perform tests.check(e like '%suppliers_auto_pay_complete_check%', 'Contrainte : paiement automatique impossible sur une fiche incomplète');
  e := tests.err('insert into public.suppliers (name, auto_payments_enabled, preferred_payment_provider, payment_phone, payment_beneficiary_name) values (''Auto non vérifié'', true, ''wave'', ''771234567'', ''Moi'')');
  perform tests.check(e like '%suppliers_auto_pay_complete_check%', 'Contrainte : paiement automatique impossible sans vérification des coordonnées');
  insert into public.suppliers (name, is_active, preferred_payment_provider, payment_phone, payment_beneficiary_name, payment_verified_at, auto_payments_enabled) values ('Auto complet', true, 'wave', '771234567', 'Awa Diop', now(), true);
  perform tests.check((select auto_payments_enabled from public.suppliers where name = 'Auto complet'), 'Contrainte : paiement automatique accepté sur une fiche complète et vérifiée');
  update public.suppliers set payment_phone = '781234567' where name = 'Auto complet';
  perform tests.check(not (select auto_payments_enabled from public.suppliers where name = 'Auto complet') and (select payment_verified_at from public.suppliers where name = 'Auto complet') is null, 'Changer le compte de paiement retire la vérification et coupe le paiement automatique');
  e := tests.err('update public.suppliers set is_active = false, auto_payments_enabled = true where name = ''Auto complet'''); perform tests.check(e like '%suppliers_auto_pay_complete_check%', 'Contrainte : fournisseur inactif sans paiement automatique');
  delete from public.suppliers where name in ('Auto complet');
end $$;

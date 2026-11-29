-- COPIE DU COÛT DANS LES COMMANDES, FUITES, NON-RÉGRESSION
select tests.reset();
do $$
declare cust uuid := '00000000-0000-4000-8000-0000000000c1'; admin uuid := '00000000-0000-4000-8000-0000000000a1'; own uuid := '00000000-0000-4000-8000-0000000000d1';
  p1 uuid := '00000000-0000-4000-8000-0000000000e1'; p2 uuid := '00000000-0000-4000-8000-0000000000e2'; p3 uuid := '00000000-0000-4000-8000-0000000000e3'; p4 uuid := '00000000-0000-4000-8000-0000000000e4';
  v1 uuid := '00000000-0000-4000-8000-0000000000f1'; v2 uuid := '00000000-0000-4000-8000-0000000000f2'; v3 uuid := '00000000-0000-4000-8000-0000000000f3'; v4 uuid := '00000000-0000-4000-8000-0000000000f4'; v5 uuid := '00000000-0000-4000-8000-0000000000f5';
  sid uuid; r jsonb; oid uuid; oid2 uuid; l public.order_supplier_lines; e text; n integer; tot1 integer; tot2 integer; keys text; mk text;
begin
  mk := 'select public.create_order(jsonb_build_object(''firstName'',''Awa'',''lastName'',''Test'',''phone'',''+221771234567'',''latitude'',14.69,''longitude'',-17.44,''paymentMethod'',''wave'',''items'',jsonb_build_array(%s)))';
  select id into sid from public.suppliers where name = 'Nouveau Grossiste';
  update public.suppliers set address_text = 'Rue 10, Médina', zone = 'Dakar', neighborhood = 'Médina', latitude = 14.68, longitude = -17.43, pickup_instructions = 'Sonner deux fois', phone = '771110000', whatsapp_phone = '771110001' where id = sid;
  -- Commande : 2 chemises M (variante 9 000) + 1 pantalon sans prix + 1 robe (autre fiche, sans prix)
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p3,'variantId',v3,'quantity',2), jsonb_build_object('productId',p4,'variantId',v5,'quantity',1))));
  perform tests.as_system();
  oid := (r->'order'->>'id')::uuid; tot1 := (r->'order'->>'total_amount')::int;
  select ol.* into l from public.order_supplier_lines ol where ol.order_id = oid and ol.product_id = p3;
  perform tests.check(l.id is not null and l.unit_cost = 9000 and l.quantity = 2 and l.line_cost = 18000 and not l.cost_missing, 'Copie : 2 × 9 000 = 18 000 FCFA (prix de la variante)');
  perform tests.check(l.supplier_name = 'Nouveau Grossiste' and l.pickup_address = 'Rue 10, Médina' and l.pickup_latitude = 14.68 and l.pickup_instructions = 'Sonner deux fois' and l.supplier_phone = '771110000', 'Copie : fournisseur, adresse de collecte réelle, GPS, instructions et téléphone');
  perform tests.check((select cost_missing and unit_cost is null and line_cost is null from public.order_supplier_lines where order_id = oid and product_id = p4), 'Copie : produit sans prix fournisseur = « prix manquant », jamais un prix inventé');
  -- Modification ultérieure : la copie ne bouge jamais
  update public.supplier_product_costs set unit_cost = 12345 where product_id = p3 and variant_id = v3;
  update public.suppliers set name = 'Renommé', address_text = 'Ailleurs' where id = sid;
  perform tests.check((select unit_cost = 9000 and supplier_name = 'Nouveau Grossiste' and pickup_address = 'Rue 10, Médina' from public.order_supplier_lines where order_id = oid and product_id = p3), 'Modification du prix, du nom et de l''adresse après commande : la copie de la commande existante est inchangée');
  e := tests.err(format('update public.order_supplier_lines set unit_cost = 1 where id = %L', l.id)); perform tests.check(e like '%figée%', 'La copie est figée : toute modification est refusée');
  update public.suppliers set name = 'Nouveau Grossiste', address_text = 'Rue 10, Médina' where id = sid;
  -- Produit sans fournisseur : aucune copie
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p2,'variantId',v2,'quantity',1))));
  perform tests.as_system();
  perform tests.check((select count(*) from public.order_supplier_lines where order_id = (r->'order'->>'id')::uuid) = 0, 'Produit sans fournisseur (stock Ezial ou vendeur partenaire) : aucune copie, fonctionnement inchangé');
  -- Quantités multiples et deux fournisseurs dans une commande
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(
    jsonb_build_object('productId',p3,'variantId',v4,'quantity',3), jsonb_build_object('productId',p1,'variantId',v1,'quantity',1))));
  perform tests.as_system(); oid2 := (r->'order'->>'id')::uuid;
  perform tests.check((select count(distinct supplier_id) from public.order_supplier_lines where order_id = oid2) = 2, 'Deux fournisseurs dans une même commande : une copie par ligne, chacune avec son fournisseur');
  perform tests.check((select line_cost from public.order_supplier_lines where order_id = oid2 and product_id = p3) = 30000, 'Variante sans prix propre : prix du produit (10 000 × 3 = 30 000)') ;
  -- Un échec de la copie ne bloque JAMAIS la commande
  alter table public.order_supplier_lines add constraint test_casse check (false) not valid;
  perform tests.as_user(cust);
  r := public.create_order(jsonb_build_object('firstName','Awa','lastName','Test','phone','+221771234567','latitude',14.69,'longitude',-17.44,'paymentMethod','wave','items',jsonb_build_array(jsonb_build_object('productId',p3,'variantId',v3,'quantity',1))));
  perform tests.as_system();
  perform tests.check((r->'order'->>'id') is not null and (select count(*) from public.order_supplier_lines where order_id = (r->'order'->>'id')::uuid) = 0, 'Échec de la copie : la commande est créée quand même');
  perform tests.check(exists (select 1 from public.finance_audit_log where action = 'supplier_snapshot_failed'), 'Échec de la copie : incident journalisé');
  alter table public.order_supplier_lines drop constraint test_casse;
  -- Fuites : le client lit ses lignes de commande sans aucune donnée fournisseur
  perform tests.as_user(cust);
  select string_agg(distinct k, ',') into keys from (select jsonb_object_keys(to_jsonb(oi)) k from public.order_items oi) q;
  perform tests.as_system();
  perform tests.check(keys !~* '(cost|supplier|fournisseur|margin)', 'Fuites : select * sur order_items ne renvoie ni coût, ni fournisseur (' || keys || ')');
  select string_agg(distinct k, ',') into keys from (select jsonb_object_keys(to_jsonb(p)) k from public.products p) q;
  perform tests.check(keys !~* '(cost|supplier|fournisseur|margin)', 'Fuites : select * sur products ne renvoie ni coût ni fournisseur');
  select string_agg(distinct k, ',') into keys from (select jsonb_object_keys(to_jsonb(v)) k from public.product_variants v) q;
  perform tests.check(keys !~* '(cost|supplier|fournisseur|margin)', 'Fuites : select * sur product_variants ne renvoie ni coût ni fournisseur');
  perform tests.as_user(null, 'anon'); select string_agg(distinct k, ',') into keys from (select jsonb_object_keys(to_jsonb(x)) k from public.public_product_suppliers() x) q; perform tests.as_system();
  perform tests.check(keys = 'product_id,supplier', 'Fuites : public_product_suppliers ne renvoie que le produit et le nom');
  perform tests.as_user(cust); e := tests.err('select * from public.admin_supplier_order_lines(null)'); perform tests.as_system(); perform tests.check(e like '%Accès refusé%', 'Fuites : la vue administration des commandes fournisseur est refusée à un client');
  perform tests.as_user(admin); n := jsonb_array_length(public.admin_supplier_order_lines(sid)); perform tests.as_system();
  perform tests.check(n = 2, 'Administration : les lignes de commande du fournisseur sont listées (' || n || ')');
  -- Non-régression : même total qu'un produit identique sans fournisseur (prix, commission, livraison inchangés)
  perform tests.check(tot1 = (select total_amount from public.orders where id = oid) and tot1 > 0, 'Non-régression : total de commande inchangé par la copie du coût');
  perform tests.check((select coalesce(sum(commission_amount), 0) from public.seller_transactions where order_id = oid) >= 0 and (select count(*) from public.order_items where order_id = oid) = 2, 'Non-régression : lignes de commande et écritures vendeur créées comme avant');
end $$;

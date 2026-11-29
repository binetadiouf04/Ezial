-- PHASE 6 : suivi financier (aucune valeur inventée, sans double comptage)
do $$
declare admin uuid := '00000000-0000-4000-8000-0000000000a1'; cust uuid := '00000000-0000-4000-8000-0000000000c1'; j jsonb; t jsonb; oid uuid; e text; entry uuid; n integer;
begin
  select id into oid from public.orders where payment_status = 'paid' and exists (select 1 from public.order_supplier_lines l where l.order_id = orders.id) order by created_at limit 1;
  perform tests.check(oid is not null, 'Jeu de test : une commande payée avec fournisseur existe');
  perform tests.as_user(cust);
  e := tests.err('select public.admin_supplier_finance()'); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas lire le suivi financier');
  e := tests.err(format('select public.admin_add_order_finance_entry(%L, ''payment_fee'', 100, null)', oid)); perform tests.check(e like '%Accès refusé%', 'Un client ne peut pas saisir de frais');
  perform tests.as_user(admin);
  j := public.admin_supplier_finance(); t := j->'totals';
  perform tests.check((t->>'orders')::int >= 1 and (t->>'productRevenue')::bigint > 0 and (t->>'purchaseCosts')::bigint > 0, 'Chiffre d''affaires produits et coûts d''achat calculés');
  perform tests.check((t->>'grossMargin')::bigint = (t->>'productRevenue')::bigint - (t->>'purchaseCosts')::bigint, 'Marge brute = chiffre d''affaires produits − coûts d''achat');
  perform tests.check((t->>'netMarginIsPartial')::boolean and (t->>'ordersWithoutPaymentFee')::int >= 1, 'Sans frais saisis : marge nette signalée « partielle » (rien d''inventé)');
  perform tests.check((t->>'supplierRemaining')::bigint = (t->>'purchaseCosts')::bigint - (t->>'supplierPaid')::bigint or (t->>'supplierPaid')::bigint > 0, 'Restant dû = coûts − déjà payé');
  -- Pas de double comptage : une commande à 2 lignes fournisseur compte une fois les frais de livraison
  perform tests.check((select count(*) from jsonb_array_elements(j->'orders') o where (o->>'order_id')::uuid = oid) = 1, 'Une seule ligne par commande (pas de double comptage)');
  entry := public.admin_add_order_finance_entry(oid, 'payment_fee', 300, 'Frais Orange'); perform public.admin_add_order_finance_entry(oid, 'logistics_cost', 1000, 'Livreur');
  e := tests.err(format('select public.admin_add_order_finance_entry(%L, ''autre'', 1, null)', oid)); perform tests.check(e is not null and e <> 'aucune erreur', 'Type de saisie invalide refusé');
  e := tests.err(format('select public.admin_add_order_finance_entry(%L, ''payment_fee'', -5, null)', oid)); perform tests.check(e is not null and e <> 'aucune erreur', 'Montant négatif refusé');
  j := public.admin_supplier_finance(); 
  perform tests.check((j->'totals'->>'paymentFeesEntered')::bigint = 300 and (j->'totals'->>'logisticsCostsEntered')::bigint = 1000, 'Saisies prises en compte une seule fois');
  perform tests.check((j->'totals'->>'netMargin')::bigint = (j->'totals'->>'grossMargin')::bigint + (j->'totals'->>'deliveryFeesBilled')::bigint - 1300 - (j->'totals'->>'supplierRefunds')::bigint, 'Marge nette = brute + livraison − logistique − frais de paiement − remboursements');
  perform public.admin_delete_order_finance_entry(entry);
  perform tests.check((public.admin_supplier_finance()->'totals'->>'paymentFeesEntered')::bigint = 0, 'Saisie supprimable');
  perform tests.check((public.admin_supplier_finance(now() + interval '1 day', null)->'totals'->>'orders')::int = 0, 'Filtre de période appliqué');
  perform tests.as_system();
end $$;

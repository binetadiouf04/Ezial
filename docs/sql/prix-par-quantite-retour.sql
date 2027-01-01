-- Retour arrière de prix-par-quantite.sql : chaque article reprend son prix à l'unité. Les commandes passées gardent leur prix.
-- La colonne products.quantity_prices reste (le site la lit) : la vider suffit à tout arrêter, sans rien casser.
begin;
create table if not exists ezial_private.quantity_prices_sauvegarde as select id, quantity_prices, now() as le from public.products where quantity_prices is not null;
update public.products set quantity_prices = null where quantity_prices is not null;
commit;
-- Pour remettre : update public.products p set quantity_prices = s.quantity_prices from ezial_private.quantity_prices_sauvegarde s where s.id = p.id;

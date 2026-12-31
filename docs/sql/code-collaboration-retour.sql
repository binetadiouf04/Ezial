-- Retour arrière de code-collaboration.sql : le code est arrêté, les commandes déjà passées ne changent pas.
-- La fonction promotion_is_collab reste (utilisée par les statistiques pour les commandes offertes déjà passées).
begin;
update public.promotions set status = 'ended' where code = 'COLLAB01' and status <> 'ended';
drop trigger if exists trg_b_orders_collab on public.orders;
drop function if exists ezial_private.trg_orders_collab();
commit;

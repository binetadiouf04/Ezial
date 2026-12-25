-- Retour arrière de retablir-commande.sql : retire le rétablissement (aucune donnée modifiée ; les commandes déjà rétablies le restent).
drop function if exists public.admin_restorable_order_shops(uuid);
drop function if exists public.admin_restore_order_shop(uuid);
drop function if exists ezial_private.restore_order_shop(uuid, uuid);

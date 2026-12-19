-- Retour arrière de commandes-48h-annulation-admin.sql : retire l'annulation Admin (les annulations déjà faites restent) et
-- revient aux relances de whatsapp-vendeurs-admin.sql (24 h : l'Admin prévenue, WhatsApp seulement pour les vendeurs activés).
drop function if exists public.admin_cancel_order_shop(uuid, text, text);
drop function if exists ezial_private.whatsapp_enqueue_seller_always(text, text, uuid, uuid, uuid, uuid, text, interval);
-- À réexécuter ensuite : la fonction ezial_private.seller_order_reminders() de docs/sql/whatsapp-vendeurs-admin.sql.
-- Le motif « seller_no_response » reste autorisé (aucune ligne existante ne doit être modifiée).

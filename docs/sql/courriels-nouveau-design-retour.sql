-- Retour arrière de courriels-nouveau-design.sql : retire les déclencheurs d'annulation / remboursement. Les anciennes
-- définitions des fonctions d'enfilage (e-mails à l'ancien format) sont dans courriels-commande.sql et
-- international-9-retrait-annonce.sql : les rejouer pour revenir à l'ancien format. Les lignes déjà envoyées ne changent pas.
drop trigger if exists z_cancel_mail on public.order_shop_cancellations;
drop trigger if exists z_refund_mail on public.order_shop_cancellations;
drop trigger if exists z_refund_mail on public.customer_refunds;
drop function if exists ezial_private.trg_cancel_refund_mails();
drop function if exists ezial_private.enqueue_cancel_email(uuid);
drop function if exists ezial_private.enqueue_refund_email(text, uuid, integer, text);

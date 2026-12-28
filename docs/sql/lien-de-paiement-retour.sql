-- Retour arrière de lien-de-paiement.sql : plus aucun nouveau lien. Les commandes déjà rouvertes suivent leur délai normal.
drop function if exists public.admin_create_payment_link(uuid);
drop function if exists public.payment_link_begin(text, text, text);

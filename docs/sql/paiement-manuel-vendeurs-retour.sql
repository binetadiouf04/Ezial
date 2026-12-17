-- Retour arrière de paiement-manuel-vendeurs.sql (les paiements manuels déjà enregistrés restent dans l'historique). Idempotent.
begin;
drop function if exists public.admin_pay_shop_manually(uuid, text, text, text);
drop function if exists public.admin_sellers_owed();
commit;

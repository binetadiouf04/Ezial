-- Retour arrière de docs/sql/admin-vendeuses-contact.sql.
-- Supprime seulement la fonction de lecture ; aucune donnée touchée.
-- Ezial Admin continue de fonctionner (téléphone de la boutique et état du
-- paiement lus comme avant, sans e-mail ni téléphone du compte vendeur).
begin;
drop function if exists public.admin_seller_contacts();
commit;

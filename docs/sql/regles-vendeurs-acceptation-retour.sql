-- Ezial — retour arrière de docs/sql/regles-vendeurs-acceptation.sql.
-- Supprime les fonctions et la table des acceptations des règles vendeurs
-- (les acceptations enregistrées sont perdues : elles devront être redonnées
-- après une nouvelle exécution de la migration). Ezial Pro n'affiche plus la
-- fenêtre des règles tant que la fonction est absente.
-- Rejouable, une transaction.
begin;
drop function if exists public.my_seller_rules_status();
drop function if exists public.accept_seller_rules(text);
drop table if exists public.seller_rules_acceptances;
drop function if exists ezial_private.seller_rules_version();
commit;

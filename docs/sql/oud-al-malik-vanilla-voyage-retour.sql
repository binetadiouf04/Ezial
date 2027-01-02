-- Retour arrière (2 janv. 2027, demande de la personne) : Vanilla Voyage déplacé de la fiche Unisexe (EZ-MAI-0012) à la fiche Femme (EZ-MAI-0038).
-- Le remet dans Unisexe avec sa photo, et remet les deux photos de groupe d'avant (ezial_private.malik_groupes_sauvegarde).
begin;
update public.product_variants set product_id='3b436988-f7d3-48fc-99be-1c123e4dce7e' where product_id='4cf9e4ca-c2c7-4026-88f7-d89fa52eaa2e' and attributes->>'Senteur'='Vanilla Voyage';
update public.product_images set product_id='3b436988-f7d3-48fc-99be-1c123e4dce7e', sort_order=9 where product_id='4cf9e4ca-c2c7-4026-88f7-d89fa52eaa2e' and color='Vanilla Voyage';
delete from public.product_images where sort_order=0 and product_id in (select product_id from ezial_private.malik_groupes_sauvegarde);
insert into public.product_images select * from ezial_private.malik_groupes_sauvegarde;
commit;

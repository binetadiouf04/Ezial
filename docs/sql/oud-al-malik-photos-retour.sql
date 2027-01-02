-- Retour arrière des photos Oud Al Malik (2 janv. 2027, demande de la personne) : remet les anciennes photos de groupe des 3 fiches.
-- Nouvelles photos : 1 groupe par fiche (ses parfums seulement), puis une photo par senteur avec ses accords, reliée par `color`.
-- Les fichiers d'origine sont toujours dans le stockage ; lignes gardées dans ezial_private.malik_photos_sauvegarde.
begin;
delete from public.product_images where product_id in (select product_id from ezial_private.malik_photos_sauvegarde);
insert into public.product_images select * from ezial_private.malik_photos_sauvegarde;
commit;

-- Retour arrière des photos MaisonTeranga (1er janv. 2027, demande de la personne) : remet les anciennes photos et la vidéo.
-- Les fichiers d'origine sont toujours dans le stockage ; lignes gardées dans ezial_private.maisonteranga_photos_sauvegarde.
begin;
delete from public.product_images where product_id in (select product_id from ezial_private.maisonteranga_photos_sauvegarde);
insert into public.product_images select * from ezial_private.maisonteranga_photos_sauvegarde;
commit;

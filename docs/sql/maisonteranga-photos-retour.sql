-- Retour arrière des photos MaisonTeranga (1er janv. 2027, demande de la personne) : remet les anciennes photos et la vidéo.
-- Les fichiers d'origine sont toujours dans le stockage ; lignes gardées dans ezial_private.maisonteranga_photos_sauvegarde.
-- 2 janv. 2027 : Azzure Aoud (EZ-MAI-0037) a sa propre fiche, avec ses 2 photos prises à Liquid Brun. Après un retour, lui remettre des photos ou le dépublier.
begin;
delete from public.product_images where id in (select id from ezial_private.maisonteranga_photos_sauvegarde);
delete from public.product_images where product_id in (select product_id from ezial_private.maisonteranga_photos_sauvegarde);
insert into public.product_images select * from ezial_private.maisonteranga_photos_sauvegarde;
commit;

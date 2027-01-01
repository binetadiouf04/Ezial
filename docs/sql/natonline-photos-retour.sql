-- Retour arrière des photos NatOnline (1er janv. 2027, accord de la vendeuse) : remet ses anciennes photos et sa vidéo.
-- Les fichiers d'origine sont toujours dans le stockage ; lignes gardées dans ezial_private.natonline_photos_sauvegarde.
begin;
delete from public.product_images where product_id in (select product_id from ezial_private.natonline_photos_sauvegarde);
insert into public.product_images select * from ezial_private.natonline_photos_sauvegarde;
commit;

-- Retour arrière des senteurs MaisonTeranga (1er janv. 2027) : remet une seule variante par fiche, avec son stock et le texte d'avant.
-- À lancer seulement si aucune senteur créée n'a été commandée depuis (sinon les lignes de commande perdent leur variante).
begin;
delete from public.product_variants v using ezial_private.maisonteranga_variantes_sauvegarde s
 where v.product_id = s.product_id and v.id not in (select id from ezial_private.maisonteranga_variantes_sauvegarde);
update public.product_variants v set attributes = s.attributes, stock = s.stock, price = s.price from ezial_private.maisonteranga_variantes_sauvegarde s where s.id = v.id;
update public.products p set description = s.produit->>'description' from ezial_private.maisonteranga_malik_sauvegarde s where p.id = (s.produit->>'id')::uuid;
commit;

-- 2 janv. 2027 (demande de la personne) : Oud Al Malik en 3 fiches. EZ-MAI-0012 = Mixte (14 senteurs, même adresse de page),
-- EZ-MAI-0038 = Femme (7), EZ-MAI-0039 = Homme (3). Déjà appliqué. Les senteurs au genre non confirmé restent dans Mixte.
-- Retour : remettre toutes les senteurs dans EZ-MAI-0012, puis archiver les deux autres fiches (ci-dessous).
-- Changer une senteur de fiche : update public.product_variants set product_id = (select id from public.products where reference = 'EZ-MAI-0039') where id = '…';
begin;
update public.product_variants set product_id = '3b436988-f7d3-48fc-99be-1c123e4dce7e'
 where product_id in (select id from public.products where reference in ('EZ-MAI-0038', 'EZ-MAI-0039'));
update public.products set status = 'draft' where reference in ('EZ-MAI-0038', 'EZ-MAI-0039');
update public.products set name = 'Collection Oud Al Malik – eau de parfum',
  description = 'La collection Oud Al Malik réunit 24 eaux de parfum en flacon de 50 ml. Choisissez votre senteur dans la liste, pour vous ou pour offrir.'
 where reference = 'EZ-MAI-0012';
commit;

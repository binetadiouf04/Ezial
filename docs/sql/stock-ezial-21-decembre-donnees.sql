-- Données : date de disponibilité du stock propre d'Ezial (21 déc. 2026 00:00, heure de Dakar = UTC).
-- À exécuter APRÈS stock-ezial-21-decembre.sql, et seulement pour les produits confirmés par la personne.
-- Par défaut rien n'est modifié : décommenter les lignes des produits confirmés.
-- Liste lue en production le 15 déc. 2026 : produits d'Ezial Boutique (shops.is_official) sans
-- fournisseur (aucune ligne dans product_suppliers). Les produits avec fournisseur ne sont jamais
-- concernés (stock du fournisseur, disponible) : la fonction d'administration les refuse.
-- Alternative sans SQL : Ezial Admin > Produits > « Disponible à partir du ».

update public.products p
   set available_from = '2026-12-21 00:00:00+00'
 where p.id in (
   '00000000-0000-0000-0000-000000000000'  -- ligne neutre (aucun produit), à laisser
   -- , '7105f5ac-afe7-4d02-9069-e41ae393eb88'  -- EZ-EZI-0003 Brume Bath and body works Japanese cherry
   -- , '36bdfdd1-cb74-41c5-80f1-dc1071858f45'  -- EZ-EZI-0004 Brume bath and body works Into the night
   -- , 'a8735ec3-8b12-4c77-895d-f39ad2e9d6a4'  -- EZ-EZI-0006 Brume bath and body works Champagne toast
   -- , 'e513dc14-2857-4ee3-ad91-cc0a9cd3e41a'  -- EZ-EZI-0008 Brume bath and body works Covered in Roses (désactivé)
   -- , 'd773ac0e-d56f-4166-8afe-87fca3fafeeb'  -- EZ-EZI-0010 Brume bath and body works Warm vanilla sugar
   -- , '518d8aaa-4c9b-4510-af36-c9611dac0119'  -- EZ-EZI-0012 Bougie bath and body works Sunny Coconut
   -- , 'd6fb1725-cdf8-44d6-8f3c-bc04a658565c'  -- EZ-EZI-0015 Bougie bath and body works Champagne toast
   -- , '4c81e624-3e5d-48cd-afd9-572e1d12d05d'  -- EZ-EZI-0018 Robe nuisette noire asymétrique (désactivé)
   -- , 'bd52ba18-e2d4-4a1c-ae15-f06211820782'  -- EZ-EZI-0019 Ensemble nuisette noir en coton et dentelle (désactivé)
   -- , '9d0139a1-2e22-47ea-8b04-32ea95cc2c19'  -- EZ-EZI-0021 24 pièces de press-on nails nude effet marbre vert & doré
   -- , '6f95c272-a2fd-4288-93e2-57890906ad9a'  -- EZ-EZI-0022 24 pièces de press-on nails nude léopard & doré
   -- , 'c233c951-dff9-4d66-b92a-be866a746955'  -- EZ-EZI-0052 Air Jordan 1 High style Off-White (désactivé)
   -- , '692d2898-5158-43f3-bb13-d1195261a1fd'  -- EZ-EZI-0062 Faux cils volumineux effet glamour – 7 paires
   -- , 'ed21d38d-83c6-42a9-8795-d6c3b9467897'  -- EZ-EZI-0063 Faux cils effet wispy – 7 paires
   -- , '1e7e5800-34c9-49fd-a629-c1be5e1521e4'  -- EZ-EZI-0069 Vernis Halal Henné Booster
   -- , '00409c35-0666-4337-ac4e-e9ded08a6506'  -- EZ-EZI-0082 Brume Bath & Body Works Vanilla Romance
   -- , 'e83dc738-533d-4d31-bb41-7865bf92674f'  -- EZ-EZI-0083 Faux cils effet naturel – Lot de 5 paires
   -- , '60de83f0-5131-4ddc-9221-3925cf38d030'  -- EZ-EZI-0084 Demi-faux cils glamour – Effet œil de chat
   -- , '2b6bb01b-03e8-4da0-8295-07e39d4bd1ad'  -- EZ-EZI-0085 Bougie Bath and body work Sun-Drenched Linen
   -- , 'c44ec64d-63ea-447c-bda1-7f5a8a4a346e'  -- EZ-EZI-0086 30 Press-on Nails French Manucure
   -- , '22cce3b9-64d8-45a8-995f-fc0957a557db'  -- EZ-EZI-0087 Autocollants adhésifs double face pour faux ongles – 600 pièces
   -- , '198b9050-9d18-46b4-bf94-2147541b92af'  -- EZ-EZI-0088 Collier prénom Adja Argenté
   -- , 'bd3dfcc2-7351-4412-a656-ce110fc623d1'  -- EZ-EZI-0089 Collier prénom Awa Argenté
   -- , '41d9363d-13fc-4964-93c6-cabf9a6068c7'  -- EZ-EZI-0090 Collier prénom Fatou Argenté
   -- , '7dcd08ab-66a4-45fe-bf1d-5a0dc492df0d'  -- EZ-EZI-0091 Set de 15 éponges et houppettes de maquillage
   -- , '918af576-161b-4dbf-8d16-f2f4b2645a2f'  -- EZ-EZI-0092 24 Press-on Nails French Manucure avec strass
   -- , '28e48680-4a56-4359-a6e3-557f25549f5e'  -- EZ-EZI-0093 Lot de 2 flacons de colle liquide pour faux ongles
   -- , 'ec3a9d46-7f3b-46ab-a557-102575a955b2'  -- EZ-EZI-0094 Lot de 2 colle pour faux cils transparente
   -- , '850e45ec-3e42-4259-80fc-93f04182065a'  -- EZ-EZI-0095 24 pièces de press-on nails bordeaux brillant
   -- , '317a6afc-90fd-4bcc-8b9f-96294b5ca040'  -- EZ-EZI-0096 24 pièces press-on nails French manucure ombrée rose et blanc
   -- , '20d317fc-224d-4c8e-9296-d231d3377617'  -- EZ-EZI-0097 Blush liquide NYX Sweet Cheeks
   -- , 'a630fe62-f590-49c7-9471-43feb9ae8c5b'  -- EZ-EZI-0098 Gloss repulpant L'Oréal Paris Infaillible Plump
   -- , '4ffc2e17-e280-43ee-ae23-94e298726a3a'  -- EZ-EZI-0099 Anticernes Maybelline Instant Anti-Age Eraser
   -- , 'b6364019-4195-46c8-81e7-e997abbf61cc'  -- EZ-EZI-0100 La Roche-Posay Effaclar Duo+M Unifiant teint clair
   -- , '37cf6f0c-79a7-4b77-9a5c-9510b77bbcc6'  -- EZ-EZI-0101 La Roche-Posay Effaclar Duo+M Unifiant Teinte foncée
   -- , '2b84bf34-2558-454b-aa12-3e191dbb0269'  -- EZ-EZI-0102 Fond de teint Maybelline Super Stay 30H teinte 355
   -- , '2ef85073-3243-47f4-8afa-17f7bd444182'  -- EZ-EZI-0103 Bronzer L'Oréal Paris Infaillible 24H
   -- , 'ccce34aa-22c2-45ae-a334-4e55957af65e'  -- EZ-EZI-0104 Fard à paupières doré scintillant L'Oréal Paris Color Queen
   -- , '0d633fa5-bbe3-4036-b77d-63c0b9d58182'  -- EZ-EZI-0105 Gel à sourcils transparent Nicka K Flex Fix
   -- , '13ff40a5-dab0-4324-a465-0eee75847b9a'  -- EZ-EZI-0106 Lot de 5 paires de boucles d'oreilles fantaisie
   -- , '2e0bc073-f3e5-40e0-a0fc-b2654e596079'  -- EZ-EZI-0107 Lot de 5 paires de boucles d'oreilles créoles
   -- , 'c8b33fcc-0538-43ac-bb29-aef08d53137f'  -- EZ-EZI-0108 Press-on nails courts noirs et nude à motifs léopard
   -- , '950d6a06-966c-4ff3-b791-8d701d95c1cd'  -- EZ-EZI-0109 Press-on nails French manucure nude et doré pailleté
   -- , 'ff718413-85cd-42c0-be0f-ec9388412462'  -- EZ-EZI-0113 Burkini noir avec paréo rose
   -- , '8c6d214f-5a11-466c-8261-5554d9831835'  -- EZ-EZI-0119 Set de 3 bandeau pour cheveux
   -- , '8a2883cb-199c-464a-95b7-79c1ad68ce4d'  -- EZ-EZI-0120 24 pièces de boucle d'oreille à tige
   -- , '54f8d15d-b58b-4b28-8723-d22e9ba7458a'  -- EZ-EZI-0121 Lot de 12 paires de boucles d'oreilles en perle
 )
   and exists (select 1 from public.shops s where s.id = p.shop_id and s.is_official)
   and not exists (select 1 from public.product_suppliers ps where ps.product_id = p.id);

-- Vérification :
-- select p.reference, p.name, p.available_from from public.products p where p.available_from is not null order by p.reference;

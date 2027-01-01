-- 1er janv. 2027 (demande de la personne) : photos du dossier Drive en premier sur les fiches MaisonTeranga,
-- une senteur par parfum quand une fiche en regroupe plusieurs, 10 pièces par senteur, sa photo reliée.
-- Retour : docs/sql/maisonteranga-photos-retour.sql (photos) et docs/sql/maisonteranga-senteurs-retour.sql (senteurs).
update public.product_images pi set color = c.nom
from (values (6,'Oud Al Layl'),(7,'Lamsat Harir'),(8,'Intense Musk'),(18,'Liquid Brun'),(25,'Oud & Roses'),(26,'Rose Noir'),
             (27,'Pesca'),(28,'Summer'),(29,'I Love Mom 19'),(30,'Vanilla Powdery')) c(ref, nom)
join ezial_private.mt_import m on m.ref = c.ref
where pi.product_id = m.product_id and pi.sort_order in (100 + c.ref * 2, 101 + c.ref * 2);

update public.product_images pi set color = c.nom
from (values (170,'Reef 33'),(171,'Club de Night'),(172,'Pink Baby')) c(s, nom)
where pi.sort_order = c.s and pi.product_id in ('bed883e1-43e2-4db9-aa30-99c974e71e5c','d8c891e8-7be1-4cae-b18d-88740ff40600');

create temp table garder(id uuid, rang int, nom text) on commit drop;
insert into garder values
 ('bba739d7-db15-4726-9984-af518d33c328',1,'Azzure Aoud'),('beb12506-f584-4927-adca-d3261aa66e79',3,'Azzure Aoud'),
 ('a4a807c3-f8fe-4028-941a-e4aa3044b1f2',1,'Princess'),('1a1f2bb5-a139-464b-87c0-0a2a4525582d',1,'Timeless'),('6ef5ddb8-57ad-4da4-b0ee-b9196e2be953',1,'Promise'),
 ('00581a55-8815-40c2-be80-28198ec5fcb1',5,null),('74c30fe8-bfa0-4546-a284-d321b39ed2ec',4,null),
 ('8eb41883-f33f-4a94-aec7-a55b21a477b6',1,'Bianco Latte'),('32e0d238-37f2-4a37-bd56-7f339a5adbd3',1,'California Dream'),
 ('9616e6c2-9d92-4f47-ad0f-b0a7c21b7408',1,'Candy Dreams'),('4d69cf3b-b42c-4312-a5d7-0d1729d7241b',1,'Marshmallow Blush'),
 ('afe48d65-545d-47a7-836f-9651bfb8d7d8',4,null);
update public.product_images pi set color = g.nom from garder g where g.id = pi.id;

-- Les anciennes photos remplacées quittent la fiche (fichiers et lignes gardés pour le retour).
delete from public.product_images pi using (select distinct product_id from ezial_private.mt_import) m
where pi.product_id = m.product_id and pi.sort_order < 100 and not exists (select 1 from garder g where g.id = pi.id);

-- Ordre : photos des parfums, accords, autres, photo de groupe, vidéo.
update public.product_images pi set sort_order = o.n, is_primary = (o.n = 0)
from (select x.id, row_number() over (partition by x.product_id order by
        coalesce(g.rang, case when x.sort_order >= 170 then 1 when x.sort_order % 2 = 0 then 0 else 2 end), x.sort_order) - 1 as n
      from public.product_images x left join garder g on g.id = x.id
      where x.product_id in (select product_id from ezial_private.mt_import)) o
where o.id = pi.id;

create temp table senteurs(product_id uuid, n int, nom text) on commit drop;
insert into senteurs select v.p::uuid, s.n, s.nom from (values
 ('3b436988-f7d3-48fc-99be-1c123e4dce7e', array['La Felle','Dubai Meydan','Lychee','Cleopatra','Vanilla Voyage','Hypnotic Poison','Bleu de Chanel','Oud Al Malik','Al Fareed','Oud Pour Klassic','Marshmallow Dream','Royal Black','Ombre Nomade','Royal Intense','Oud & Rose','Bianco Latte','Taraf','Reef 33','CR7','Black Mist','Pink Baby','Bleu Musk','Malik One','Casanova']),
 ('b38ebc8f-f964-47a7-a75f-d7ee6ce45401', array['Liquid Brun','Azzure Aoud']),
 ('054381c0-7fae-4ecf-819b-3a14e64af9fc', array['Oud Al Layl','Lamsat Harir','Intense Musk']),
 ('3516a883-a3dd-437f-90d1-119497b3fc6e', array['Oud & Roses','Rose Noir']),
 ('bed883e1-43e2-4db9-aa30-99c974e71e5c', array['Pesca','Summer','I Love Mom 19','Reef 33']),
 ('d8c891e8-7be1-4cae-b18d-88740ff40600', array['Vanilla Powdery','Bianco Latte','California Dream','Candy Dreams','Marshmallow Blush','Club de Night','Pink Baby']),
 ('e33e5de2-fd6e-46f8-9b2c-61afe9033444', array['Promise','Timeless','Princess'])) v(p, noms)
 cross join lateral unnest(v.noms) with ordinality s(nom, n);

-- La variante unique devient la première senteur ; les autres sont créées au même prix.
update public.product_variants v set attributes = jsonb_build_object('Senteur', s.nom), stock = 10
from senteurs s where s.product_id = v.product_id and s.n = 1 and v.attributes = '{}'::jsonb;
insert into public.product_variants (product_id, attributes, price, stock)
select s.product_id, jsonb_build_object('Senteur', s.nom), p.base_price, 10
from senteurs s join public.products p on p.id = s.product_id
where not exists (select 1 from public.product_variants v where v.product_id = s.product_id and v.attributes->>'Senteur' = s.nom)
order by s.product_id, s.n;

update public.products set description = 'La collection Oud Al Malik réunit 24 eaux de parfum en flacon de 50 ml. Choisissez votre senteur dans la liste, pour vous ou pour offrir.'
where id = '3b436988-f7d3-48fc-99be-1c123e4dce7e';

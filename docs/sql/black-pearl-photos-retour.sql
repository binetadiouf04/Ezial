-- Black Pearl (1er janv. 2027) : photos remplacées avec l'accord de la vendeuse, khimar et collant + voile rangés dans Modeste.
-- RETOUR ARRIÈRE : remet les anciennes photos (fichiers toujours dans le stockage) et l'ancien classement.
begin;
delete from public.product_images where product_id in ('ba27ce52-2a6c-44cc-b532-d38a11f90942','46cb761d-2493-4db8-b64c-a42a438d502a','79080eaf-9e7d-4fde-aa2d-e8a01d37ef27','761520c8-7df3-485a-b448-879812439cbb','03bc980d-c4ce-4576-85fa-ae1971ec13d0');
insert into public.product_images (id, product_id, storage_path, thumbnail_storage_path, is_primary, sort_order, media_type)
select v.id::uuid, v.pid::uuid, d||v.pid||'/'||v.f, d||v.pid||'/'||v.t, v.so = 0, v.so, 'image'
from (select '61fadcdd-f777-49a7-aeb0-eb07ced31d45/'::text d) x, (values
 ('b1aeb67b-9258-4582-beb1-bc169cb327f2','ba27ce52-2a6c-44cc-b532-d38a11f90942','0-clvhqk-photo-1798040872218.webp','0-thumb-gbevnh-photo-1798040872218-thumb.webp',0),
 ('4863f88a-311d-4a27-87e8-03a5752eb446','46cb761d-2493-4db8-b64c-a42a438d502a','0-gprknw-photo-1798753178812.webp','0-thumb-fe9j4e-photo-1798753178812-thumb.webp',0),
 ('597336f4-73ce-46be-a563-32f84b5ea749','79080eaf-9e7d-4fde-aa2d-e8a01d37ef27','0-pewqvx-photo-1798753409357.webp','0-thumb-yfuy8p-photo-1798753409357-thumb.webp',0),
 ('8d5f5f34-c0ac-459c-a94b-4d7306aea3c9','761520c8-7df3-485a-b448-879812439cbb','0-whtjxs-photo-1798753506532.webp','0-thumb-kgawag-photo-1798753506532-thumb.webp',0),
 ('efc2956b-1c9c-4287-93a1-514d45c2be28','761520c8-7df3-485a-b448-879812439cbb','0-17s4dv-photo-1798753640678.webp','0-thumb-j77658-photo-1798753640678-thumb.webp',1),
 ('33e15b9b-887d-4eb8-9abe-c9963ebd92e4','03bc980d-c4ce-4576-85fa-ae1971ec13d0','0-qlukev-photo-1798754000751.webp','0-thumb-ukyjns-photo-1798754000751-thumb.webp',0)
) v(id,pid,f,t,so);
update public.products set category='autres', subcategory='', descriptive_attributes='{"Fait à la main":["Oui"]}'::jsonb where reference in ('EZ-BLA-0004','EZ-BLA-0006');
commit;

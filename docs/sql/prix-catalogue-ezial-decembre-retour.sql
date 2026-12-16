-- Retour arrière : prix promo et dates de fin d'avant le 15 déc. 2026.
begin;
with avant(reference, promo, fin) as (values
  ('EZ-EZI-0003',6800,'2027-01-15 00:00:00+00'::timestamptz),('EZ-EZI-0004',6800,'2027-01-15 00:00:00+00'),
  ('EZ-EZI-0006',6800,'2027-01-15 00:00:00+00'),('EZ-EZI-0010',6800,'2027-01-15 00:00:00+00'),
  ('EZ-EZI-0082',6800,'2027-01-15 00:00:00+00'),
  ('EZ-EZI-0012',14500,'2027-01-15 00:00:00+00'),('EZ-EZI-0015',14500,'2027-01-15 00:00:00+00'),('EZ-EZI-0085',14500,null),
  ('EZ-EZI-0088',5250,null),('EZ-EZI-0089',5250,null),('EZ-EZI-0090',5250,null),
  ('EZ-EZI-0070',12000,'2026-11-18 00:00:00+00'),('EZ-EZI-0071',11500,null),('EZ-EZI-0072',10800,null))
update public.products p
   set is_promo = true, promo_price = a.promo, promo_end = a.fin
  from avant a, public.shops s
 where p.reference = a.reference and s.id = p.shop_id and s.is_official;
commit;

-- Prix du catalogue Ezial (décembre 2026), boutique officielle uniquement (shops.is_official).
-- Les commandes passées gardent leur prix (prix unitaire copié dans les lignes de commande).
-- Le prix de base (base_price) reste le prix de référence barré ; le nouveau prix devient le prix promo, sans date de fin.
-- 14 produits : 5 brumes Bath & Body Works (5 500), 3 bougies Bath & Body Works (13 000),
-- 3 colliers prénom (4 900), 3 montres Casio (10 900). Variantes : prix = base_price, la remise s'applique au prorata.
begin;
with cible(reference, nouveau) as (values
  ('EZ-EZI-0003',5500),('EZ-EZI-0004',5500),('EZ-EZI-0006',5500),('EZ-EZI-0010',5500),('EZ-EZI-0082',5500),
  ('EZ-EZI-0012',13000),('EZ-EZI-0015',13000),('EZ-EZI-0085',13000),
  ('EZ-EZI-0088',4900),('EZ-EZI-0089',4900),('EZ-EZI-0090',4900),
  ('EZ-EZI-0070',10900),('EZ-EZI-0071',10900),('EZ-EZI-0072',10900))
update public.products p
   set is_promo = true, promo_price = c.nouveau, promo_start = null, promo_end = null
  from cible c, public.shops s
 where p.reference = c.reference and s.id = p.shop_id and s.is_official and p.base_price > c.nouveau;
commit;

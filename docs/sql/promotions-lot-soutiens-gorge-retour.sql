-- Retour : supprime la campagne « Lot soutiens-gorge » et le type « lot » (à n'exécuter que si la migration a été appliquée).
begin;
delete from public.promotion_targets where promotion_id in (select id from public.promotions where kind = 'lot');
delete from public.promotions where kind = 'lot';
-- promotion_compute : rejouer la définition d'origine enregistrée dans ezial_private.promotions_saved_functions ou docs/sql/promotions-2-commande.sql.
alter table public.promotions drop constraint if exists promotions_tiers_check;
alter table public.promotions drop constraint if exists promotions_value_check;
alter table public.promotions add constraint promotions_value_check check (
  (kind = 'percent' and value >= 1 and value <= 90) or (kind = 'fixed' and value > 0 and value = trunc(value))
  or (kind = 'free_delivery' and value >= 0) or (kind = 'test_price' and value >= 0 and value = trunc(value)));
alter table public.promotions drop constraint if exists promotions_kind_check;
alter table public.promotions add constraint promotions_kind_check check (kind = any (array['fixed','percent','free_delivery','test_price']));
alter table public.promotions drop column if exists tiers;
commit;

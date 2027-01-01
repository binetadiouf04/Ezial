-- Retour arrière de cadeau-et-delai.sql : plus aucun délai ni cadeau. Les colonnes restent (le site les lit).
begin;
create table if not exists ezial_private.cadeau_delai_sauvegarde as select id, urgent_ok, ready_days, gift_product_id, now() as le from public.products where not urgent_ok or ready_days is not null or gift_product_id is not null;
update public.products set urgent_ok = true, ready_days = null, gift_product_id = null where not urgent_ok or ready_days is not null or gift_product_id is not null;
commit;

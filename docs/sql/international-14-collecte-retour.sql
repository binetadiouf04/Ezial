-- Retour arrière de international-14-collecte.sql : plus de frais de collecte par boutique.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.intl_v14_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v14_sauvegarde order by name loop execute d; end loop;
  end if;
end $$;
drop function if exists ezial_private.intl_quote_items(uuid, integer, jsonb);
alter table public.international_settings drop column if exists collect_fee_per_shop_xof;
drop table if exists ezial_private.intl_v14_sauvegarde;
commit;

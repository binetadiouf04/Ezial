-- Retour arrière de international-12-poids.sql : règles de poids et intl_item_weight d'avant.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.intl_v12_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v12_sauvegarde loop execute d; end loop;
  end if;
  if to_regclass('ezial_private.intl_v12_regles') is not null then
    delete from public.intl_weight_rules;
    insert into public.intl_weight_rules select * from ezial_private.intl_v12_regles;
  end if;
end $$;
drop table if exists ezial_private.intl_v12_sauvegarde;
drop table if exists ezial_private.intl_v12_regles;
commit;

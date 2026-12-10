-- Retour arrière de international-13-style-lourd.sql.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.intl_v13_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v13_sauvegarde loop execute d; end loop;
  end if;
end $$;
delete from public.intl_weight_rules where category = 'vetements' and subcategory = '' and keyword in ('mode africaine', 'mode modeste');
drop table if exists ezial_private.intl_v13_sauvegarde;
commit;

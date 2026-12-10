-- Retour arrière de international-15-code-test-gp.sql.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.intl_v15_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v15_sauvegarde loop execute d; end loop;
  end if;
end $$;
drop table if exists ezial_private.intl_v15_sauvegarde;
drop function if exists ezial_private.order_has_test_code(uuid);
commit;

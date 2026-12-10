-- Retour arrière de international-10-paiements.sql : rétablit les fonctions sauvegardées (Retrait GP par carte seulement).
-- Les commandes GP déjà payées par Wave ou Orange Money restent valables.
begin;
do $$
declare d text;
begin
  if to_regclass('ezial_private.intl_v10_sauvegarde') is not null then
    for d in select def from ezial_private.intl_v10_sauvegarde order by name loop execute d; end loop;
  end if;
end $$;
drop table if exists ezial_private.intl_v10_sauvegarde;
commit;

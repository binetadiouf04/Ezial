-- Retour arrière de performance-montee-en-charge.sql : remet le texte d'origine
-- des règles d'accès sauvegardées. Les index ajoutés sont laissés en place
-- (sans effet sur le comportement) ; les retirer à la main si besoin.
do $$
declare r record; sql text;
begin
  if to_regclass('ezial_private.rls_initplan_sauvegarde') is null then return; end if;
  for r in select * from ezial_private.rls_initplan_sauvegarde loop
    if not exists (select 1 from pg_policies where schemaname = r.schemaname and tablename = r.tablename and policyname = r.policyname) then
      continue;
    end if;
    sql := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if r.qual is not null then sql := sql || format(' using (%s)', r.qual); end if;
    if r.with_check is not null then sql := sql || format(' with check (%s)', r.with_check); end if;
    execute sql;
  end loop;
  delete from ezial_private.rls_initplan_sauvegarde;
end $$;

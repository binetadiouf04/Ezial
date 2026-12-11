-- Montée en charge (11 déc. 2026) — audit des conseillers Supabase.
--
-- 1. Règles d'accès (RLS) : auth.uid() / auth.role() / auth.jwt() étaient
--    réévalués pour CHAQUE ligne lue (avertissement « auth_rls_initplan », 91
--    règles). Ils sont réécrits en ( select auth.uid() ), évalué une seule fois
--    par requête. Le sens des règles ne change pas : seule la forme change.
--    Les textes d'origine sont sauvegardés dans ezial_private.rls_initplan_sauvegarde
--    (retour : performance-montee-en-charge-retour.sql).
-- 2. Index manquants sur les clés étrangères (54) : suppression/mise à jour et
--    jointures sans parcours complet de table quand les volumes grossissent.
--
-- Idempotent : peut être rejoué sans effet.

create schema if not exists ezial_private;

create table if not exists ezial_private.rls_initplan_sauvegarde (
  schemaname text not null,
  tablename text not null,
  policyname text not null,
  qual text,
  with_check text,
  saved_at timestamptz not null default now(),
  primary key (schemaname, tablename, policyname)
);
revoke all on ezial_private.rls_initplan_sauvegarde from public;

do $$
declare
  r record;
  -- auth.uid() etc. non précédé de « select » (déjà optimisé sinon).
  pat constant text := '(?<!SELECT )(?<!select )(auth\.(uid|role|jwt|email)\(\))';
  q text; w text; sql text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
       and (coalesce(qual, '') ~ 'auth\.(uid|role|jwt|email)\(\)'
            or coalesce(with_check, '') ~ 'auth\.(uid|role|jwt|email)\(\)')
  loop
    q := case when r.qual is null then null else regexp_replace(r.qual, pat, '( select \1 )', 'g') end;
    w := case when r.with_check is null then null else regexp_replace(r.with_check, pat, '( select \1 )', 'g') end;
    if q is not distinct from r.qual and w is not distinct from r.with_check then
      continue;
    end if;
    insert into ezial_private.rls_initplan_sauvegarde (schemaname, tablename, policyname, qual, with_check)
    values (r.schemaname, r.tablename, r.policyname, r.qual, r.with_check)
    on conflict (schemaname, tablename, policyname) do nothing;
    sql := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if q is not null then sql := sql || format(' using (%s)', q); end if;
    if w is not null then sql := sql || format(' with check (%s)', w); end if;
    execute sql;
  end loop;
end $$;

do $$
declare
  r record;
  idx text;
begin
  for r in
    select c.conrelid::regclass as tbl, cl.relname, c.conname,
           array_agg(a.attname order by k.ord) as cols
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_namespace n on n.oid = cl.relnamespace
      cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
     where c.contype = 'f' and n.nspname = 'public'
       and not exists (
         select 1 from pg_index i
          where i.indrelid = c.conrelid
            and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] = c.conkey
       )
     group by c.conrelid, cl.relname, c.conname
  loop
    idx := left(r.conname, 55) || '_idx';
    execute format('create index if not exists %I on %s (%s)', idx, r.tbl,
      (select string_agg(quote_ident(x), ', ') from unnest(r.cols) x));
  end loop;
end $$;

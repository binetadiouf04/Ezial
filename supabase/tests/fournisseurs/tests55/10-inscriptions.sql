-- Compteur d'utilisateurs (docs/sql/admin-inscriptions.sql).
-- La base de test n'a pas toutes les colonnes d'auth.users de production.
alter table auth.users add column if not exists created_at timestamptz not null default now(), add column if not exists email_confirmed_at timestamptz, add column if not exists email text;
select tests.reset();
do $$
declare admin uuid := '00000000-0000-4000-8000-0000000000a1'; cust uuid := '00000000-0000-4000-8000-0000000000c1';
  j jsonb; e text; n_total int;
begin
  select count(*) into n_total from auth.users u where not exists (select 1 from public.shops s where s.owner_id = u.id and s.is_official);
  perform tests.as_user(cust); e := tests.err('select public.admin_user_counts()'); perform tests.as_system();
  perform tests.check(e like '%réservée aux administrateurs%', 'Compteur d''utilisateurs : refusé à un client');
  perform tests.as_user(admin); j := public.admin_user_counts(); perform tests.as_system();
  perform tests.check((j->>'total')::int = n_total, 'Compteur d''utilisateurs : total = comptes hors boutique officielle');
  perform tests.check((j->>'customers')::int + (j->>'sellers')::int + (j->>'drivers')::int <= (j->>'total')::int and (j->>'days7')::int <= (j->>'days30')::int and (j->>'today')::int <= (j->>'days7')::int, 'Compteur d''utilisateurs : cohérence des tranches');
end $$;
select tests.reset();

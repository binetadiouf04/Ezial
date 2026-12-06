-- Ezial — nouvelle date de lancement : 19 décembre 2026 (demande de la personne, 6 déc. 2026).
-- Le site et les commandes restent ouverts dès maintenant. Les avantages Ezial Plus (essai 30 jours, accès offerts 3 ou 6 mois)
-- sont ACTIFS tout de suite, mais leur durée se compte à partir du 19 décembre 2026 00:00 UTC (00:00 à Dakar).
-- 1. activate_seller_trial : un essai activé avant le 19 déc. commence le 19 déc. (au lieu du 12).
-- 2. admin_grant_premium : un accès offert accordé avant le 19 déc. commence le 19 déc.
-- 3. Données : essais et accès offerts EN COURS qui commençaient avant le 19 déc. recalés au 19 déc. (jamais raccourcis).
--    Les abonnements payés (billing_period non nul) ne sont pas touchés.
-- Sauvegarde préalable dans ezial_private.lancement19_sauvegarde ; retour : lancement-19-decembre-retour.sql.
begin;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.activate_seller_trial(uuid)'::regprocedure);
  if position('''2026-12-12 00:00:00+00''' in d) > 0 then
    execute replace(d, '''2026-12-12 00:00:00+00''', '''2026-12-19 00:00:00+00''');
  elsif position('''2026-12-19 00:00:00+00''' in d) = 0 then
    raise exception 'activate_seller_trial a changé : migration à revoir.';
  end if;
  d := pg_get_functiondef('public.admin_grant_premium(uuid,integer,text)'::regprocedure);
  if position('v_start timestamptz := now();' in d) > 0 then
    execute replace(d, 'v_start timestamptz := now();', 'v_start timestamptz := greatest(now(), ''2026-12-19 00:00:00+00''::timestamptz);');
  elsif position('''2026-12-19 00:00:00+00''' in d) = 0 then
    raise exception 'admin_grant_premium a changé : migration à revoir.';
  end if;
end $$;

-- Sauvegarde (une seule fois : une réexécution ne l'écrase pas).
create table if not exists ezial_private.lancement19_sauvegarde (
  kind text not null, id uuid not null, data jsonb not null, saved_at timestamptz not null default now(), primary key (kind, id));
revoke all on table ezial_private.lancement19_sauvegarde from public, anon, authenticated;
insert into ezial_private.lancement19_sauvegarde (kind, id, data)
select 'grant', g.id, to_jsonb(g) from public.premium_grants g where g.status = 'active' and g.starts_at < '2026-12-19 00:00:00+00'
on conflict do nothing;
insert into ezial_private.lancement19_sauvegarde (kind, id, data)
select 'sub', s.shop_id, to_jsonb(s) from public.seller_subscriptions s
 where s.billing_period is null
   and (s.trial_start < '2026-12-19 00:00:00+00' and s.trial_end > now()
        or exists (select 1 from public.premium_grants g where g.shop_id = s.shop_id and g.status = 'active' and g.starts_at < '2026-12-19 00:00:00+00'))
on conflict do nothing;

-- Essais 30 jours en cours : départ au 19 déc.
update public.seller_subscriptions s
   set pro_until = case when s.pro_until = s.trial_end then '2026-12-19 00:00:00+00'::timestamptz + interval '30 days' else s.pro_until end,
       pro_started_at = case when s.pro_started_at = s.trial_start then '2026-12-19 00:00:00+00'::timestamptz else s.pro_started_at end,
       trial_start = '2026-12-19 00:00:00+00', trial_end = '2026-12-19 00:00:00+00'::timestamptz + interval '30 days', updated_at = now()
 where s.billing_period is null and s.trial_used and s.trial_start < '2026-12-19 00:00:00+00' and s.trial_end > now();

-- Accès offerts en cours (3 ou 6 mois, prolongations comprises) : départ au 19 déc.
with b as (select g.id, (data->>'starts_at')::timestamptz old_start from public.premium_grants g
             join ezial_private.lancement19_sauvegarde sv on sv.kind = 'grant' and sv.id = g.id
            where g.status = 'active' and g.starts_at < '2026-12-19 00:00:00+00')
update public.premium_grants g
   set starts_at = '2026-12-19 00:00:00+00',
       ends_at = '2026-12-19 00:00:00+00'::timestamptz + make_interval(months => g.granted_months + g.extended_months),
       original_ends_at = '2026-12-19 00:00:00+00'::timestamptz + make_interval(months => g.granted_months),
       prior_pro_until = case when g.prior_pro_until is not null and g.prior_pro_until = (select (sv.data->>'trial_end')::timestamptz from ezial_private.lancement19_sauvegarde sv where sv.kind = 'sub' and sv.id = g.shop_id)
                              then (select s.trial_end from public.seller_subscriptions s where s.shop_id = g.shop_id) else g.prior_pro_until end,
       updated_at = now()
  from b where b.id = g.id;

-- Abonnement de la boutique : jamais raccourci, aligné sur l'accès offert recalé.
update public.seller_subscriptions s
   set pro_until = greatest(s.pro_until, g.ends_at),
       pro_started_at = case when s.pro_started_at = (sv.data->>'starts_at')::timestamptz then g.starts_at else s.pro_started_at end,
       updated_at = now()
  from public.premium_grants g
  join ezial_private.lancement19_sauvegarde sv on sv.kind = 'grant' and sv.id = g.id
 where g.shop_id = s.shop_id and g.status = 'active' and s.billing_period is null;

commit;

-- Retour arrière de lancement-19-decembre.sql : remet le 12 déc. dans les fonctions et restaure les essais / accès offerts
-- sauvegardés (seulement les lignes encore actives, sans toucher aux abonnements payés depuis).
begin;
do $$
declare d text;
begin
  d := pg_get_functiondef('public.activate_seller_trial(uuid)'::regprocedure);
  execute replace(d, '''2026-12-19 00:00:00+00''', '''2026-12-12 00:00:00+00''');
  d := pg_get_functiondef('public.admin_grant_premium(uuid,integer,text)'::regprocedure);
  execute replace(d, 'v_start timestamptz := greatest(now(), ''2026-12-19 00:00:00+00''::timestamptz);', 'v_start timestamptz := now();');
end $$;
update public.premium_grants g
   set starts_at = (sv.data->>'starts_at')::timestamptz, ends_at = (sv.data->>'ends_at')::timestamptz,
       original_ends_at = (sv.data->>'original_ends_at')::timestamptz, prior_pro_until = (sv.data->>'prior_pro_until')::timestamptz,
       extended_months = (sv.data->>'extended_months')::smallint, updated_at = now()
  from ezial_private.lancement19_sauvegarde sv where sv.kind = 'grant' and sv.id = g.id and g.status = 'active';
update public.seller_subscriptions s
   set trial_start = (sv.data->>'trial_start')::timestamptz, trial_end = (sv.data->>'trial_end')::timestamptz,
       pro_started_at = (sv.data->>'pro_started_at')::timestamptz, pro_until = (sv.data->>'pro_until')::timestamptz, updated_at = now()
  from ezial_private.lancement19_sauvegarde sv where sv.kind = 'sub' and sv.id = s.shop_id and s.billing_period is null;
drop table ezial_private.lancement19_sauvegarde;
commit;

-- Abonnement Ezial Plus : test à montant réduit pour un compte testeur (17 déc. 2026).
-- Demande de la propriétaire : tester le paiement réel d'un abonnement pour 25 FCFA avec Wave.
-- Constats : (1) Wave était refusé pour tous les abonnements (interrupteur « wave_enabled » inexistant, aucun testeur Wave) ;
--           (2) le plan de test « test_25 » n'existe plus.
-- Après :
--   * payment_testers.subscription_test_amount (25 à 100 FCFA, NULL = aucun test) : seul un compte testeur AVEC ce montant paie
--     son abonnement ce montant-là ; tous les autres paient 6 000 / 20 000 FCFA comme avant ;
--   * Wave pour les abonnements : interrupteur général (collections_enabled) OU compte testeur, comme pour les commandes ;
--   * confirmation d'un paiement de test : accès Ezial Plus d'1 jour, aucune ligne dans subscription_payments (historique réel
--     intact), premium_paid_ever / période inchangés ; message « TEST » pour l'administration.
-- Idempotent (repère « abo-test »). Retour : abonnement-test-testeurs-retour.sql.
begin;
alter table public.payment_testers add column if not exists subscription_test_amount integer;
-- Moyens essayables par le testeur (lue par la fonction Edge subscription-payment-initiate) ; NULL = Orange Money seulement (comme avant).
alter table public.payment_testers add column if not exists providers text[];
alter table public.payment_testers drop constraint if exists payment_testers_subscription_test_amount_check;
alter table public.payment_testers add constraint payment_testers_subscription_test_amount_check
  check (subscription_test_amount is null or subscription_test_amount between 25 and 100);

create or replace function pg_temp.abo_patch(p_sig text, p_pairs text[]) returns void language plpgsql as $f$
declare v_def text; i integer; n integer;
begin
  v_def := replace(pg_get_functiondef(p_sig::regprocedure), E'\r', '');
  if position('abo-test' in v_def) > 0 then return; end if;
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    n := (length(v_def) - length(replace(v_def, p_pairs[2*i-1], ''))) / length(p_pairs[2*i-1]);
    if n <> 1 then raise exception '% a changé : repère % introuvable (% occurrence(s)). Rien n''a été modifié.', p_sig, i, n; end if;
    v_def := replace(v_def, p_pairs[2*i-1], p_pairs[2*i]);
  end loop;
  execute v_def;
end $f$;

select pg_temp.abo_patch('public.subscription_payments_create_attempt(uuid,text,text,uuid)', array[
  $a$v_enabled := coalesce((to_jsonb(s) ->> 'wave_enabled')::boolean, false);$a$,
  $b$v_enabled := coalesce((to_jsonb(s) ->> 'wave_enabled')::boolean, false) or coalesce(s.collections_enabled, false) or ezial_private.is_payment_tester(p_user_id) /* abo-test */;$b$,
  $a$if v_amount is null then raise exception 'Périodicité d''abonnement invalide.' using errcode = 'P0001'; end if;$a$,
  $b$if v_amount is null then raise exception 'Périodicité d''abonnement invalide.' using errcode = 'P0001'; end if;
  v_amount := coalesce((select pt.subscription_test_amount from public.payment_testers pt where pt.user_id = p_user_id), v_amount); /* abo-test */$b$]);

select pg_temp.abo_patch('ezial_private.subscription_confirm_attempt(uuid,text,integer,uuid)', array[
  $a$v_other uuid; v_label text; v_provider_label text; v_n integer;$a$,
  $b$v_other uuid; v_label text; v_provider_label text; v_n integer; v_test boolean; /* abo-test */$b$,
  $a$a.amount is distinct from ezial_private.subscription_attempt_price(a.billing_period)) then$a$,
  $b$(a.amount is distinct from ezial_private.subscription_attempt_price(a.billing_period) and not exists (select 1 from public.payment_testers pt where pt.user_id = a.requested_by and pt.subscription_test_amount = a.amount))) then$b$,
  $a$  v_start := case when v_is_fresh then now() else v_sub.pro_until end;
  v_end := v_start + public.subscription_plan_interval(a.billing_period);
  v_formula := case a.billing_period when 'annual' then 'annuel (12 mois)' else 'trimestriel (3 mois)' end;$a$,
  $b$  v_test := a.amount is distinct from ezial_private.subscription_attempt_price(a.billing_period);
  if v_test then
    v_start := now();
    v_end := greatest(now() + interval '1 day', coalesce(v_sub.pro_until, now()));
    v_formula := 'de test (' || a.amount || ' FCFA, 1 jour)';
  else
  v_start := case when v_is_fresh then now() else v_sub.pro_until end;
  v_end := v_start + public.subscription_plan_interval(a.billing_period);
  v_formula := case a.billing_period when 'annual' then 'annuel (12 mois)' else 'trimestriel (3 mois)' end;
  end if;$b$,
  $a$  insert into public.subscription_payments (shop_id, amount, payment_method, reference, status, requested_by, requested_at,$a$,
  $b$  if not v_test then
  insert into public.subscription_payments (shop_id, amount, payment_method, reference, status, requested_by, requested_at,$b$,
  $a$case when p_manual_by is null then 'online' else 'admin' end);

  if v_sub.id is null then$a$,
  $b$case when p_manual_by is null then 'online' else 'admin' end);
  end if;

  if v_sub.id is null then$b$,
  $a$values (a.shop_id, 'pro', v_end, true, v_start, true, true, a.billing_period);$a$,
  $b$values (a.shop_id, 'pro', v_end, not v_test, v_start, not v_test, true, case when v_test then null else a.billing_period end);$b$,
  $a$set plan = 'pro', pro_until = v_end, expiry_warned_at = null, updated_at = now(),$a$,
  $b$set plan = 'pro', pro_until = v_end, expiry_warned_at = case when v_test then now() else null end, updated_at = now(),$b$,
  $a$premium_paid_ever = true, plan_chosen = true, billing_period = a.billing_period$a$,
  $b$premium_paid_ever = premium_paid_ever or not v_test, plan_chosen = true, billing_period = case when v_test then billing_period else a.billing_period end$b$,
  $a$case a.billing_period when 'annual' then 'annuel' else 'trimestriel' end$a$,
  $b$case when v_test then 'TEST, 1 jour' when a.billing_period = 'annual' then 'annuel' else 'trimestriel' end$b$]);
commit;
select 'test abonnement' as controle, position('abo-test' in pg_get_functiondef('public.subscription_payments_create_attempt(uuid,text,text,uuid)'::regprocedure)) > 0
  and position('abo-test' in pg_get_functiondef('ezial_private.subscription_confirm_attempt(uuid,text,integer,uuid)'::regprocedure)) > 0 as ok;

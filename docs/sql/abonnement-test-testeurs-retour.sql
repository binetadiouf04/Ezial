-- Retour arrière de abonnement-test-testeurs.sql : les abonnements ne connaissent plus de montant de test ; Wave redevient fermé
-- pour les abonnements (état d'avant). Les paiements de test déjà confirmés restent lisibles. Idempotent.
begin;
create or replace function pg_temp.abo_unpatch(p_sig text, p_pairs text[]) returns void language plpgsql as $f$
declare v_def text; i integer; n integer;
begin
  v_def := replace(pg_get_functiondef(p_sig::regprocedure), E'\r', '');
  if position('abo-test' in v_def) = 0 then return; end if;
  for i in 1 .. array_length(p_pairs, 1) / 2 loop
    n := (length(v_def) - length(replace(v_def, p_pairs[2*i-1], ''))) / length(p_pairs[2*i-1]);
    if n <> 1 then raise exception '% : repère % introuvable (% occurrence(s)). Rien n''a été modifié.', p_sig, i, n; end if;
    v_def := replace(v_def, p_pairs[2*i-1], p_pairs[2*i]);
  end loop;
  execute v_def;
end $f$;

select pg_temp.abo_unpatch('public.subscription_payments_create_attempt(uuid,text,text,uuid)', array[
  $x$v_enabled := coalesce((to_jsonb(s) ->> 'wave_enabled')::boolean, false) or coalesce(s.collections_enabled, false) or ezial_private.is_payment_tester(p_user_id) /* abo-test */;$x$,
  $x$v_enabled := coalesce((to_jsonb(s) ->> 'wave_enabled')::boolean, false);$x$,
  $x$if v_amount is null then raise exception 'Périodicité d''abonnement invalide.' using errcode = 'P0001'; end if;
  v_amount := coalesce((select pt.subscription_test_amount from public.payment_testers pt where pt.user_id = p_user_id), v_amount); /* abo-test */$x$,
  $x$if v_amount is null then raise exception 'Périodicité d''abonnement invalide.' using errcode = 'P0001'; end if;$x$]);
select pg_temp.abo_unpatch('ezial_private.subscription_confirm_attempt(uuid,text,integer,uuid)', array[
  $x$v_other uuid; v_label text; v_provider_label text; v_n integer; v_test boolean; /* abo-test */$x$,
  $x$v_other uuid; v_label text; v_provider_label text; v_n integer;$x$,
  $x$(a.amount is distinct from ezial_private.subscription_attempt_price(a.billing_period) and not exists (select 1 from public.payment_testers pt where pt.user_id = a.requested_by and pt.subscription_test_amount = a.amount))) then$x$,
  $x$a.amount is distinct from ezial_private.subscription_attempt_price(a.billing_period)) then$x$,
  $x$  v_test := a.amount is distinct from ezial_private.subscription_attempt_price(a.billing_period);
  if v_test then
    v_start := now();
    v_end := greatest(now() + interval '1 day', coalesce(v_sub.pro_until, now()));
    v_formula := 'de test (' || a.amount || ' FCFA, 1 jour)';
  else
  v_start := case when v_is_fresh then now() else v_sub.pro_until end;
  v_end := v_start + public.subscription_plan_interval(a.billing_period);
  v_formula := case a.billing_period when 'annual' then 'annuel (12 mois)' else 'trimestriel (3 mois)' end;
  end if;$x$,
  $x$  v_start := case when v_is_fresh then now() else v_sub.pro_until end;
  v_end := v_start + public.subscription_plan_interval(a.billing_period);
  v_formula := case a.billing_period when 'annual' then 'annuel (12 mois)' else 'trimestriel (3 mois)' end;$x$,
  $x$  if not v_test then
  insert into public.subscription_payments (shop_id, amount, payment_method, reference, status, requested_by, requested_at,$x$,
  $x$  insert into public.subscription_payments (shop_id, amount, payment_method, reference, status, requested_by, requested_at,$x$,
  $x$case when p_manual_by is null then 'online' else 'admin' end);
  end if;

  if v_sub.id is null then$x$,
  $x$case when p_manual_by is null then 'online' else 'admin' end);

  if v_sub.id is null then$x$,
  $x$values (a.shop_id, 'pro', v_end, not v_test, v_start, not v_test, true, case when v_test then null else a.billing_period end);$x$,
  $x$values (a.shop_id, 'pro', v_end, true, v_start, true, true, a.billing_period);$x$,
  $x$set plan = 'pro', pro_until = v_end, expiry_warned_at = case when v_test then now() else null end, updated_at = now(),$x$,
  $x$set plan = 'pro', pro_until = v_end, expiry_warned_at = null, updated_at = now(),$x$,
  $x$premium_paid_ever = premium_paid_ever or not v_test, plan_chosen = true, billing_period = case when v_test then billing_period else a.billing_period end$x$,
  $x$premium_paid_ever = true, plan_chosen = true, billing_period = a.billing_period$x$,
  $x$case when v_test then 'TEST, 1 jour' when a.billing_period = 'annual' then 'annuel' else 'trimestriel' end$x$,
  $x$case a.billing_period when 'annual' then 'annuel' else 'trimestriel' end$x$]);
alter table public.payment_testers drop constraint if exists payment_testers_subscription_test_amount_check;
alter table public.payment_testers drop column if exists subscription_test_amount;
alter table public.payment_testers drop column if exists providers;
commit;

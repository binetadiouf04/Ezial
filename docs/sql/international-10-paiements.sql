-- Ezial International v10 — Retrait GP payable par Wave, Orange Money ou carte (demande de la personne, 10 déc. 2026).
--  * Le Retrait GP n'exige plus la carte bancaire : il est ouvert dès que l'international est activé (ou pour les
--    comptes de test). Le moyen de paiement choisi au checkout est envoyé tel quel à create_order(), qui accepte
--    'wave', 'orange_money', 'card' ; chaque moyen reste soumis à son propre interrupteur au moment du paiement.
--  * L'activation de l'international ne dépend plus de la carte.
--  * Frais de paiement estimés (finance, budget des lots) : frais carte appliqués aux seules commandes payées par carte.
-- Retour : international-10-paiements-retour.sql.
begin;

create table if not exists ezial_private.intl_v10_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.intl_v10_sauvegarde from public, anon, authenticated;
insert into ezial_private.intl_v10_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('intl_open', 'ezial_private.intl_open(uuid)'),
  ('create_international_order', 'public.create_international_order(jsonb)'),
  ('admin_intl_save', 'public.admin_intl_save(text,jsonb)'),
  ('admin_intl_finance', 'public.admin_intl_finance(timestamptz,timestamptz)'),
  ('intl_batch_budget', 'ezial_private.intl_batch_budget(uuid)')) x(n, sig)
on conflict (name) do nothing;

-- 1. Ouverture du Retrait GP : plus de condition « carte ».
create or replace function ezial_private.intl_open(p_user uuid)
 returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null
     and (coalesce((select s.enabled from public.international_settings s where s.id), false) or ezial_private.is_payment_tester(p_user));
$$;

-- 2. Patches par remplacement exact (refusés si la fonction a changé).
do $$
declare v_def text; a text; b text;
begin
  -- create_international_order : moyen de paiement choisi (Wave, Orange Money ou carte).
  v_def := replace(pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure), E'\r', '');
  a := $x$jsonb_build_object('paymentMethod', 'card', 'shopFulfillments'$x$;
  b := $x$jsonb_build_object('paymentMethod', case when payload->>'paymentMethod' in ('wave', 'orange_money', 'card') then payload->>'paymentMethod' else 'card' end, 'shopFulfillments'$x$;
  if position(b in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'create_international_order a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- admin_intl_save : activer l'international ne demande plus la carte.
  v_def := replace(pg_get_functiondef('public.admin_intl_save(text,jsonb)'::regprocedure), E'\r', '');
  a := $x$      if not coalesce((select s.enabled and s.api_ready and s.api_environment = 'live' from public.card_payment_settings s where s.id), false) then
        raise exception 'Activation impossible : le paiement par carte doit d''abord être actif en production.' using errcode = 'P0001';
      end if;
$x$;
  if position(a in v_def) > 0 or position('card_payment_settings' in v_def) > 0 then
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'admin_intl_save a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, '');
  end if;

  -- admin_intl_finance : frais carte sur les seules commandes payées par carte.
  v_def := replace(pg_get_functiondef('public.admin_intl_finance(timestamptz,timestamptz)'::regprocedure), E'\r', '');
  a := 'round(o.total_amount * v_fee / 100.0) as pay_fee';
  b := 'case when o.payment_method = ''card'' then round(o.total_amount * v_fee / 100.0) else 0 end as pay_fee';
  if position(b in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'admin_intl_finance a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- intl_batch_budget : idem.
  v_def := replace(pg_get_functiondef('ezial_private.intl_batch_budget(uuid)'::regprocedure), E'\r', '');
  a := 'sum(round(o.total_amount * coalesce((select fee_percent from public.card_payment_settings where id), 0) / 100.0))';
  b := 'sum(case when o.payment_method = ''card'' then round(o.total_amount * coalesce((select fee_percent from public.card_payment_settings where id), 0) / 100.0) else 0 end)';
  if position(b in v_def) = 0 then
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'intl_batch_budget a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;

-- Vérifications
select 'intl_open sans carte' as controle, position('card_payment_open' in pg_get_functiondef('ezial_private.intl_open(uuid)'::regprocedure)) = 0 as ok
union all select 'commande GP : moyen choisi', position('''wave'', ''orange_money'', ''card''' in pg_get_functiondef('public.create_international_order(jsonb)'::regprocedure)) > 0
union all select 'activation sans carte', position('card_payment_settings' in pg_get_functiondef('public.admin_intl_save(text,jsonb)'::regprocedure)) = 0
union all select 'finance : frais carte ciblés', position('o.payment_method = ''card''' in pg_get_functiondef('public.admin_intl_finance(timestamptz,timestamptz)'::regprocedure)) > 0
union all select 'budget lot : frais carte ciblés', position('o.payment_method = ''card''' in pg_get_functiondef('ezial_private.intl_batch_budget(uuid)'::regprocedure)) > 0;

commit;

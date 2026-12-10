-- Ezial Promotions v4 — code de test interne (demande de la propriétaire, 10 déc. 2026).
--  * Nouveau type de campagne « test_price » : chaque article revient à `value` FCFA l'unité (ex. 500) et la livraison
--    est entièrement offerte. La livraison reste calculée et affichée, puis remise à zéro : cela permet de contrôler
--    son prix réel en faisant de vraies commandes à petit montant.
--  * Réservé aux comptes de test (payment_testers) : pour tout autre compte, le code est « invalide ».
--  * La réduction est payée par Ezial (aucune part vendeur) : les ventes des boutiques restent au prix normal.
--  * Crée le code EZIALTEST500 (500 FCFA par article, utilisable sans limite par les comptes de test, jusqu'au 31 mars 2027).
-- Retour : promotions-4-code-test-retour.sql.
begin;

create table if not exists ezial_private.promotions_v4_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.promotions_v4_sauvegarde from public, anon, authenticated;
insert into ezial_private.promotions_v4_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('promotion_compute', 'ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'),
  ('promotion_apply_to_order', 'ezial_private.promotion_apply_to_order(uuid,text,integer)'),
  ('promotions_preview', 'public.promotions_preview(jsonb)')) x(n, sig)
where position('test_price' in pg_get_functiondef(x.sig::regprocedure)) = 0
  and position('''quantity'', oi.quantity' in pg_get_functiondef(x.sig::regprocedure)) = 0
  and position('''quantity'', v_qty' in pg_get_functiondef(x.sig::regprocedure)) = 0
on conflict (name) do nothing;

-- 1. Type de campagne
alter table public.promotions drop constraint if exists promotions_kind_check;
alter table public.promotions add constraint promotions_kind_check check (kind = any (array['fixed', 'percent', 'free_delivery', 'test_price']));
alter table public.promotions drop constraint if exists promotions_value_check;
alter table public.promotions add constraint promotions_value_check check (
  (kind = 'percent' and value >= 1 and value <= 90)
  or (kind = 'fixed' and value > 0 and value = trunc(value))
  or (kind = 'free_delivery' and value >= 0)
  or (kind = 'test_price' and value >= 0 and value = trunc(value)));

-- 2. Patches par remplacement exact (refusés si la fonction a changé, ignorés si déjà appliqués).
do $$
declare v_def text; a text; b text; n integer;
begin
  -- promotion_compute : réservé aux comptes de test + calcul « prix unitaire fixe, livraison offerte ».
  v_def := replace(pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure), E'\r', '');
  if position('test_price' in v_def) = 0 then
    a := $x$  if p_customer is not null and p.max_uses_per_customer is not null and ($x$;
    b := $x$  if p.kind = 'test_price' and not coalesce(ezial_private.is_payment_tester(p_customer), false) then
    return v_fail || jsonb_build_object('message', 'Code promo invalide.');
  end if;
$x$ || a;
    n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
    if n <> 1 then raise exception 'promotion_compute a changé (1). Rien n''a été modifié.'; end if;
    v_def := replace(v_def, a, b);
    a := $x$  elsif coalesce((p_options->>'skip_delivery')::boolean, false) then
    v_dd := 0;$x$;
    b := $x$  elsif p.kind = 'test_price' then
    -- Chaque article revient à p.value FCFA l'unité ; la livraison est entièrement offerte.
    select coalesce(sum(greatest(l.lt - round(p.value) * l.q, 0)), 0)::integer into v_pd
      from (select greatest(coalesce((e->>'line_total')::numeric, 0), 0) lt, greatest(coalesce((e->>'quantity')::numeric, 1), 0) q
              from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
             where v_skip_targets or ezial_private.promotion_line_matches(p.id, e)) l;
    v_dd := case when coalesce((p_options->>'skip_delivery')::boolean, false) then 0 else v_fee end;
$x$ || a;
    n := (length(v_def) - length(replace(v_def, a, ''))) / length(a);
    if n <> 1 then raise exception 'promotion_compute a changé (2). Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- promotion_apply_to_order : quantité de chaque ligne transmise au calcul.
  v_def := replace(pg_get_functiondef('ezial_private.promotion_apply_to_order(uuid,text,integer)'::regprocedure), E'\r', '');
  if position($x$'quantity', oi.quantity$x$ in v_def) = 0 then
    a := $x$'subcategory', pr.subcategory, 'line_total', oi.line_total,$x$;
    b := $x$'subcategory', pr.subcategory, 'line_total', oi.line_total, 'quantity', oi.quantity,$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotion_apply_to_order a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- promotions_preview : idem.
  v_def := replace(pg_get_functiondef('public.promotions_preview(jsonb)'::regprocedure), E'\r', '');
  if position($x$'quantity', v_qty$x$ in v_def) = 0 then
    a := $x$'line_total', round(v_unit * v_qty), 'delivery', v_dlv$x$;
    b := $x$'line_total', round(v_unit * v_qty), 'quantity', v_qty, 'delivery', v_dlv$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotions_preview a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;

-- 3. Le code de test
insert into public.promotions (name, code, kind, value, min_amount, starts_at, ends_at, status, audience, max_uses_total, max_uses_per_customer)
values ('Test interne : articles à 500 FCFA, livraison offerte', 'EZIALTEST500', 'test_price', 500, 0, now(), '2027-03-31 23:59:59+00', 'active', 'all', null, null)
on conflict (code) do nothing;

select 'type test_price' as controle, exists (select 1 from pg_constraint where conname = 'promotions_kind_check' and pg_get_constraintdef(oid) like '%test_price%') as ok
union all select 'calcul réservé aux testeurs', position('is_payment_tester' in pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure)) > 0
union all select 'quantités transmises (commande)', position('''quantity'', oi.quantity' in pg_get_functiondef('ezial_private.promotion_apply_to_order(uuid,text,integer)'::regprocedure)) > 0
union all select 'quantités transmises (aperçu)', position('''quantity'', v_qty' in pg_get_functiondef('public.promotions_preview(jsonb)'::regprocedure)) > 0
union all select 'code EZIALTEST500 actif', exists (select 1 from public.promotions where code = 'EZIALTEST500' and kind = 'test_price' and status = 'active');

commit;

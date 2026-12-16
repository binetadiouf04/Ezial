-- Ezial Promotions v5 — codes en pourcentage sur les articles à prix normal (demande de la personne, 15 déc. 2026).
--  * Un code en POURCENTAGE ne s'applique qu'aux lignes à prix normal : un article déjà remisé (promotion produit
--    en cours, prix payé < prix d'origine, exactement la règle de create_order : order_items.unit_price <
--    order_items.original_unit_price) garde son prix promo, sans remise supplémentaire.
--  * Si tous les articles visés sont déjà en promotion : refus « Ce code ne s'applique pas aux articles déjà en
--    promotion. » (aperçu du panier et create_order).
--  * Minimum de commande (min_amount) : inchangé, toujours calculé sur tous les articles visés par le code.
--    Plafond (max_discount) : inchangé, appliqué à la remise calculée sur les lignes à prix normal.
--  * Codes à montant FIXE, livraison offerte, code de test (test_price), campagnes automatiques non « percent » :
--    strictement inchangés.
--  * create_order n'est pas modifiée : elle appelle promotion_apply_to_order, qui transmet désormais l'indicateur.
-- Patches par remplacement exact sur les définitions de production relues le 15 déc. 2026 (empreintes md5 sans « \r » :
-- promotion_compute 8fa5f4e557a8b43d6a0a5c22fda1298e, promotion_apply_to_order 7dec0f734c9d178d2e71ad4a53697394,
-- promotions_preview a7b1220e75def71308f27a81440ad3dc). Repère introuvable : la migration s'arrête sans rien modifier.
-- Relançable. Retour : promo-pourcentage-prix-normal-retour.sql.
begin;

create table if not exists ezial_private.promotions_v5_sauvegarde (name text primary key, def text not null, saved_at timestamptz not null default now());
revoke all on table ezial_private.promotions_v5_sauvegarde from public, anon, authenticated;
insert into ezial_private.promotions_v5_sauvegarde (name, def)
select x.n, pg_get_functiondef(x.sig::regprocedure) from (values
  ('promotion_compute', 'ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'),
  ('promotion_apply_to_order', 'ezial_private.promotion_apply_to_order(uuid,text,integer)'),
  ('promotions_preview', 'public.promotions_preview(jsonb)')) x(n, sig)
where position('discounted' in pg_get_functiondef(x.sig::regprocedure)) = 0
on conflict (name) do nothing;

do $$
declare v_def text; a text; b text;
begin
  -- 1. promotion_compute : base de la remise en pourcentage = lignes visées à prix normal.
  v_def := replace(pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure), E'\r', '');
  if position('discounted' in v_def) = 0 then
    a := $x$  v_fail jsonb;
begin$x$;
    b := $x$  v_fail jsonb; v_targeted numeric := 0;
begin$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotion_compute a changé (déclarations). Rien n''a été modifié.'; end if;
    v_def := replace(v_def, a, b);

    a := $x$  select coalesce(sum(l.lt) filter (where l.ok), 0), coalesce(sum(l.lt) filter (where l.ok and l.dlv), 0), coalesce(sum(l.lt) filter (where l.dlv), 0)
    into v_eligible, v_eligible_delivered, v_total_delivered
    from (select greatest(coalesce((e->>'line_total')::numeric, 0), 0) lt, coalesce((e->>'delivery')::boolean, false) dlv,
                 v_skip_targets or ezial_private.promotion_line_matches(p.id, e) ok
            from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e) l;
  if v_eligible <= 0 then
    return v_fail || jsonb_build_object('message', 'Aucun article de votre panier n''est concerné par ce code.');
  end if;
  if v_eligible < p.min_amount then
    return v_fail || jsonb_build_object('message', format('Il manque %s d''articles concernés pour profiter de ce code (minimum %s).',
      ezial_private.promotion_fcfa(p.min_amount - v_eligible), ezial_private.promotion_fcfa(p.min_amount)));
  end if;$x$;
    b := $x$  -- Code en pourcentage : la remise ne porte que sur les lignes à prix normal (« discounted » = article déjà
  -- remisé, prix payé < prix d'origine) ; le minimum reste calculé sur tous les articles visés.
  select coalesce(sum(l.lt) filter (where l.ok), 0), coalesce(sum(l.lt) filter (where l.ok and l.dlv), 0), coalesce(sum(l.lt) filter (where l.dlv), 0),
         coalesce(sum(l.lt) filter (where l.ok and not (p.kind = 'percent' and l.discounted)), 0)
    into v_targeted, v_eligible_delivered, v_total_delivered, v_eligible
    from (select greatest(coalesce((e->>'line_total')::numeric, 0), 0) lt, coalesce((e->>'delivery')::boolean, false) dlv,
                 coalesce((e->>'discounted')::boolean, false) discounted,
                 v_skip_targets or ezial_private.promotion_line_matches(p.id, e) ok
            from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e) l;
  if v_targeted <= 0 then
    return v_fail || jsonb_build_object('message', 'Aucun article de votre panier n''est concerné par ce code.');
  end if;
  if v_targeted < p.min_amount then
    return v_fail || jsonb_build_object('message', format('Il manque %s d''articles concernés pour profiter de ce code (minimum %s).',
      ezial_private.promotion_fcfa(p.min_amount - v_targeted), ezial_private.promotion_fcfa(p.min_amount)));
  end if;
  if v_eligible <= 0 then
    return v_fail || jsonb_build_object('message', 'Ce code ne s''applique pas aux articles déjà en promotion.');
  end if;$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotion_compute a changé (montant éligible). Rien n''a été modifié.'; end if;
    v_def := replace(v_def, a, b);

    -- Répartition par boutique : même base que la remise (une boutique sans ligne à prix normal ne reçoit rien).
    a := $x$sum(greatest(coalesce((e->>'line_total')::numeric, 0), 0)) filter (where v_skip_targets or ezial_private.promotion_line_matches(p.id, e)) el,$x$;
    b := $x$sum(greatest(coalesce((e->>'line_total')::numeric, 0), 0)) filter (where (v_skip_targets or ezial_private.promotion_line_matches(p.id, e))
               and not (p.kind = 'percent' and coalesce((e->>'discounted')::boolean, false))) el,$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotion_compute a changé (répartition). Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- 2. promotion_apply_to_order (create_order) : ligne déjà remisée = prix payé < prix d'origine.
  v_def := replace(pg_get_functiondef('ezial_private.promotion_apply_to_order(uuid,text,integer)'::regprocedure), E'\r', '');
  if position('discounted' in v_def) = 0 then
    a := $x$'line_total', oi.line_total, 'quantity', oi.quantity,$x$;
    b := $x$'line_total', oi.line_total, 'quantity', oi.quantity, 'discounted', coalesce(oi.unit_price < oi.original_unit_price, false),$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotion_apply_to_order a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;

  -- 3. promotions_preview (aperçu du panier) : même règle, prix promo produit en cours < prix d'origine.
  v_def := replace(pg_get_functiondef('public.promotions_preview(jsonb)'::regprocedure), E'\r', '');
  if position('discounted' in v_def) = 0 then
    a := $x$'line_total', round(v_unit * v_qty), 'quantity', v_qty, 'delivery', v_dlv$x$;
    b := $x$'line_total', round(v_unit * v_qty), 'quantity', v_qty, 'discounted', v_unit < v_orig, 'delivery', v_dlv$x$;
    if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1 then raise exception 'promotions_preview a changé. Rien n''a été modifié.'; end if;
    execute replace(v_def, a, b);
  end if;
end $$;

-- Vérification (toutes à true) :
select 'calcul : pourcentage sur prix normal' as controle, position('discounted' in pg_get_functiondef('ezial_private.promotion_compute(public.promotions,jsonb,uuid,integer,uuid,jsonb)'::regprocedure)) > 0 as ok
union all select 'commande : lignes remisées signalées', position('discounted' in pg_get_functiondef('ezial_private.promotion_apply_to_order(uuid,text,integer)'::regprocedure)) > 0
union all select 'aperçu : lignes remisées signalées', position('discounted' in pg_get_functiondef('public.promotions_preview(jsonb)'::regprocedure)) > 0;

commit;

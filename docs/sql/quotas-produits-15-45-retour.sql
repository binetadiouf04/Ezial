-- Retour arrière de quotas-produits-15-45.sql : Free 10, Ezial Plus 30 (textes et dépublication compris).
-- Ne remet aucun produit hors ligne : une boutique qui a publié plus de 10 / 30 produits entre-temps les garde
-- jusqu'à sa prochaine fin d'abonnement ou sa prochaine sélection. Idempotent.
begin;

do $patch$
declare r record; v_def text; v_sig text;
  v_marker text := E'AS $function$\n-- quotas-15-45 : Free 15 produits publiés, Ezial Plus 45 (docs/sql/quotas-produits-15-45.sql).';
begin
  create temp table _q (ord int, sig text, old text, new text) on commit drop;
  insert into _q values
    (1, 'public.enforce_product_limit()', 'then 30 else 10', 'then 45 else 15'),
    (2, 'public.enforce_product_limit()',
        'Limite de produits publiés atteinte (% maximum pour votre forfait actuel). Passez à Ezial Plus ou désactivez un autre produit pour en publier un nouveau.',
        'Limite de % produits publiés atteinte. Enregistrez ce produit en brouillon ou mettez un autre produit hors ligne.'),
    (3, 'public.choose_published_products(uuid[])', 'then 30 else 10', 'then 45 else 15'),
    (4, 'public.process_subscription_expirations()', 'unpublish_products_over_limit(v_gift.shop_id, 10)', 'unpublish_products_over_limit(v_gift.shop_id, 15)'),
    (5, 'public.process_subscription_expirations()', 'unpublish_products_over_limit(v_row.shop_id, 10)', 'unpublish_products_over_limit(v_row.shop_id, 15)'),
    (6, 'public.process_subscription_expirations()', '10 produits publiés', '15 produits publiés'),
    (7, 'public.process_subscription_expirations()', 'vos 30 produits', 'vos 45 produits'),
    (8, 'public.process_subscription_expirations()', 'seuls 10 produits', 'seuls 15 produits'),
    (9, 'public.admin_end_premium_grant(uuid,text)', 'unpublish_products_over_limit(g.shop_id, 10)', 'unpublish_products_over_limit(g.shop_id, 15)'),
    (10, 'public.admin_end_premium_grant(uuid,text)', '10 produits publiés', '15 produits publiés'),
    (11, 'public.admin_grant_premium(uuid,integer,text)', 'à 30 produits publiés', 'à 45 produits publiés');

  for v_sig in select distinct sig from _q loop
    continue when to_regprocedure(v_sig) is null;
    v_def := replace(pg_get_functiondef(to_regprocedure(v_sig)), E'\r', '');
    continue when position(v_marker in v_def) = 0;   -- jamais appliquée ou déjà retirée
    v_def := replace(v_def, v_marker, 'AS $function$');
    for r in select * from _q where sig = v_sig order by ord desc loop
      v_def := replace(v_def, r.new, r.old);
    end loop;
    execute v_def;
  end loop;
end $patch$;

commit;

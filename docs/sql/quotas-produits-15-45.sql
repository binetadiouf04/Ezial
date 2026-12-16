-- Quotas de produits publiés : Free 15 (au lieu de 10), Ezial Plus 45 (au lieu de 30). 15 déc. 2026.
-- S'applique tout de suite à toutes les boutiques, existantes et nouvelles : la limite est calculée à chaque
-- publication d'après le forfait (seller_subscriptions), il n'y a aucune limite stockée par boutique
-- (shops.active_product_limit, toujours 25, n'est lu par aucun contrôle). La boutique officielle reste sans limite.
-- Un brouillon s'enregistre toujours : seul le passage au statut « active » compte (inchangé), et le message
-- de limite propose maintenant d'enregistrer en brouillon.
-- Fonctions modifiées par remplacement de texte sur leur définition de production : enforce_product_limit,
-- choose_published_products, process_subscription_expirations, admin_end_premium_grant (dépublication au-delà
-- de la limite Free et textes des notifications), admin_grant_premium (texte). La migration s'arrête sans rien
-- changer si un repère est introuvable. Idempotent (repère « quotas-15-45 »). Retour : quotas-produits-15-45-retour.sql.
begin;

do $patch$
declare r record; v_def text; v_sig text;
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
    if to_regprocedure(v_sig) is null then
      raise exception 'Fonction % introuvable. Rien n''a été modifié.', v_sig;
    end if;
    v_def := replace(pg_get_functiondef(to_regprocedure(v_sig)), E'\r', '');
    continue when position('quotas-15-45' in v_def) > 0;   -- déjà appliquée
    for r in select * from _q where sig = v_sig order by ord loop
      if position(r.old in v_def) = 0 then
        raise exception '% a changé : repère « % » introuvable. Rien n''a été modifié.', v_sig, r.old;
      end if;
      v_def := replace(v_def, r.old, r.new);
    end loop;
    v_def := replace(v_def, 'AS $function$', E'AS $function$\n-- quotas-15-45 : Free 15 produits publiés, Ezial Plus 45 (docs/sql/quotas-produits-15-45.sql).');
    execute v_def;
  end loop;
end $patch$;

commit;

-- Vérification (5 lignes « ok » à true) :
select p.oid::regprocedure as fonction, position('quotas-15-45' in pg_get_functiondef(p.oid)) > 0 as ok
  from pg_proc p
 where p.oid in ('public.enforce_product_limit()'::regprocedure, 'public.choose_published_products(uuid[])'::regprocedure,
                 'public.process_subscription_expirations()'::regprocedure, 'public.admin_end_premium_grant(uuid,text)'::regprocedure,
                 'public.admin_grant_premium(uuid,integer,text)'::regprocedure);

-- Suite de stats-commandes-payees.sql : popularité des produits (classement « tendances ») et statistiques
-- des promotions ne comptent que les commandes payées (même règle que order_is_unpaid()).
-- Idempotent. Retour : stats-commandes-payees-2-retour.sql.
do $mig$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.product_popularity()'::regprocedure);
  if position('o.paid_processed_at is null' in v_def) = 0 then
    v_new := replace(v_def, 'and coalesce(o.status, '''') <> ''cancelled''', 'and coalesce(o.status, '''') <> ''cancelled'' and not (o.payment_required and o.paid_processed_at is null)');
    if v_new = v_def then raise exception 'product_popularity : remplacement impossible'; end if;
    execute v_new;
  end if;
  v_def := pg_get_functiondef('public.admin_promotions_list()'::regprocedure);
  if position('o.paid_processed_at is null' in v_def) = 0 then
    v_new := replace(v_def, 'o.status <> ''cancelled''', 'o.status <> ''cancelled'' and not (o.payment_required and o.paid_processed_at is null)');
    if v_new = v_def then raise exception 'admin_promotions_list : remplacement impossible'; end if;
    execute v_new;
  end if;
end $mig$;

-- Comptabilité : une commande dont le paiement a échoué ou n'a jamais été fait n'est pas une commande
-- (demande de la personne, 25 déc. 2026). Même règle que public.order_is_unpaid() (déjà utilisée pour
-- masquer ces commandes aux vendeurs) : payment_required ET jamais payée (paid_processed_at nul).
-- admin_sales_stats : les commandes, le chiffre d'affaires, les ventes, les boutiques et produits en tête
-- ne comptent que les commandes payées ; « annulées » ne compte que celles annulées après paiement.
-- Idempotent (le remplacement est sans effet s'il est déjà fait). Retour : stats-commandes-payees-retour.sql.
do $mig$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.admin_sales_stats(timestamptz, timestamptz)'::regprocedure);
  if position('ord.paid_processed_at is null' in v_def) > 0 then return; end if;
  v_new := replace(v_def, 'and ord.status is distinct from ''cancelled''', 'and ord.status is distinct from ''cancelled'' and not (ord.payment_required and ord.paid_processed_at is null)');
  v_new := replace(v_new, 'and c.status = ''cancelled''', 'and c.status = ''cancelled'' and not (c.payment_required and c.paid_processed_at is null)');
  if v_new = v_def or v_new not like '%c.paid_processed_at is null%' then raise exception 'remplacement impossible'; end if;
  execute v_new;
end $mig$;

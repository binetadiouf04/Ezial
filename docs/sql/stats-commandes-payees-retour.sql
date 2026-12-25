-- Retour arrière : admin_sales_stats compte de nouveau toutes les commandes non annulées.
do $mig$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.admin_sales_stats(timestamptz, timestamptz)'::regprocedure);
  v_new := replace(v_def, ' and not (ord.payment_required and ord.paid_processed_at is null)', '');
  v_new := replace(v_new, ' and not (c.payment_required and c.paid_processed_at is null)', '');
  execute v_new;
end $mig$;

do $mig$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.product_popularity()'::regprocedure);
  execute replace(v_def, ' and not (o.payment_required and o.paid_processed_at is null)', '');
  v_def := pg_get_functiondef('public.admin_promotions_list()'::regprocedure);
  execute replace(v_def, ' and not (o.payment_required and o.paid_processed_at is null)', '');
end $mig$;

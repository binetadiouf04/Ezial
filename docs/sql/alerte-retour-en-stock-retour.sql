-- Retour arrière de alerte-retour-en-stock.sql (idempotent).
do $$
declare
  v_def text; v_new text;
  v_old constant text := E'  if (v_until is null or v_until <= now())\n     and exists (select 1 from public.product_variants v where v.product_id = p_product_id and v.stock > 0) then\n    return ''available'';\n  end if; -- alerte-retour-en-stock';
  v_rep constant text := E'  if v_until is null or v_until <= now() then return ''available''; end if;';
begin
  v_def := pg_get_functiondef('public.subscribe_availability_alert(uuid)'::regprocedure);
  if position('-- alerte-retour-en-stock' in v_def) = 0 then return; end if;
  v_new := replace(v_def, v_old, v_rep);
  execute v_new;
end $$;

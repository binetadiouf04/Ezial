-- Retour arrière de docs/sql/gp-depot-sans-code.sql : le code redevient obligatoire au siège.
do $m$
declare v_def text; v_start integer; v_end integer;
begin
  v_def := pg_get_functiondef('public.driver_complete_delivery(uuid,text,text)'::regprocedure);
  v_start := position('  if ezial_private.is_gp_order(m.order_id) then -- dépôt GP sans code' in v_def);
  if v_start = 0 then return; end if;
  v_end := position('  select * into c from ezial_private.delivery_codes' in v_def);
  execute substr(v_def, 1, v_start - 1) || substr(v_def, v_end);
end $m$;

do $mig$
declare d1 text; d2 text;
begin
  d1 := pg_get_functiondef('ezial_private.trg_supplier_payout_at_ready()'::regprocedure);
  execute replace(d1, 'sr.status not in (''cancelled'', ''unavailable'')', 'sr.status = ''confirmed''');
  d2 := pg_get_functiondef('ezial_private.supplier_payout_blockers(uuid)'::regprocedure);
  execute replace(d2, 'if r.status in (''cancelled'', ''unavailable'') or (r.status <> ''confirmed'' and not ezial_private.official_part_ready(r.order_id)) then', 'if r.status <> ''confirmed'' then');
end $mig$;

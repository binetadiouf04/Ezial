-- Retour : Wave redevient réservé à l'interrupteur général et aux commandes non « à payer » ; plus de rapprochement Wave.
drop function if exists public.payments_reconcile_candidates_wave(integer);
do $patch$
declare v_def text;
begin
  v_def := replace(pg_get_functiondef('public.payments_create_transaction(uuid,text,uuid)'::regprocedure), E'\r', '');
  if position('wave-testeurs' in v_def) > 0 then
    v_def := replace(v_def, 'else coalesce(s.collections_enabled, false) or ezial_private.is_payment_tester(p_user_id) /* wave-testeurs */ end', 'else coalesce(s.collections_enabled, false) end');
    v_def := replace(v_def, 'if o.payment_required and p_provider <> ''orange_money'' and not (p_provider = ''wave'' and o.payment_method = ''wave'') then', 'if o.payment_required and p_provider <> ''orange_money'' then');
    execute v_def;
  end if;
end $patch$;

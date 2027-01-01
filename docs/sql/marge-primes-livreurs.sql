-- Admin > Fournisseurs > Marge : les primes données aux livreurs sont déduites de la marge nette (demande de la personne, 1er janv. 2027).
-- Lecture seule, aucun argent déplacé. « Mon solde » les déduit déjà (driver_wallet_numbers). Idempotent.
-- Retour arrière : relancer la même chose en enlevant 'driverBonuses' et « - v_bonus ».
do $$ declare d text; n text; begin
  d := pg_get_functiondef('public.admin_supplier_finance(timestamptz, timestamptz)'::regprocedure);
  if position('driverBonuses' in d) > 0 then return; end if;
  n := replace(d, 'declare v_rows jsonb; v_tot jsonb;', 'declare v_rows jsonb; v_tot jsonb; v_bonus bigint;');
  n := replace(n, 'perform ezial_private.assert_admin();', 'perform ezial_private.assert_admin();
  select coalesce(sum(b.amount), 0) into v_bonus from public.driver_bonuses b where b.cancelled_at is null and (p_from is null or b.created_at >= p_from) and (p_to is null or b.created_at < p_to);');
  n := replace(n, '- r.supplier_refunds) filter (where r.paid), 0),', '- r.supplier_refunds) filter (where r.paid), 0) - v_bonus,
    ''driverBonuses'', v_bonus,');
  if n not like '%v_bonus bigint%' or n not like '%- v_bonus,%' or n not like '%into v_bonus%' then raise exception 'Fonction inattendue : rien changé.'; end if;
  execute n;
end $$;

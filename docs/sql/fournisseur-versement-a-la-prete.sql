-- Versement fournisseur dès que la commande est « prête » (demande de la personne, 25 déc. 2026) :
-- peu importe que le fournisseur ait répondu ou non à la demande, le versement est créé dès que la part
-- d'Ezial Boutique est prête. Restent bloquants : demande annulée ou « indisponible », commande annulée,
-- paiement client non confirmé, prix fournisseur manquant, incident ouvert, versement déjà existant.
-- (Le mode automatique / à autoriser reste réglé fournisseur par fournisseur.)
-- Idempotent. Retour : fournisseur-versement-a-la-prete-retour.sql.
do $mig$
declare d1 text; n1 text; d2 text; n2 text;
begin
  d1 := pg_get_functiondef('ezial_private.trg_supplier_payout_at_ready()'::regprocedure);
  if position('sr.status = ''confirmed''' in d1) > 0 then
    n1 := replace(d1, 'sr.status = ''confirmed''', 'sr.status not in (''cancelled'', ''unavailable'')');
    execute n1;
  end if;
  d2 := pg_get_functiondef('ezial_private.supplier_payout_blockers(uuid)'::regprocedure);
  if position('if r.status <> ''confirmed'' then' in d2) > 0 then
    n2 := replace(d2, 'if r.status <> ''confirmed'' then', 'if r.status in (''cancelled'', ''unavailable'') or (r.status <> ''confirmed'' and not ezial_private.official_part_ready(r.order_id)) then');
    execute n2;
  end if;
end $mig$;

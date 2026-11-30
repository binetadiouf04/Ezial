-- Retour arrière : le versement redevient possible seulement après la livraison.
-- Les parts déjà « disponibles » restent disponibles (aucun argent déjà versé n'est touché).
begin;
do $patch$
declare v_def text; v_new text;
  v_old text := E'-- Part de livraison prête : versable sans attendre la livraison (voir vendeur-versement-a-la-preparation.sql).\n  v_ok := v_paid and (v_delivered or (os.fulfillment_type = ''delivery'' and os.status = ''ready'')) and not v_claim_open;';
  v_repl text := 'v_ok := v_paid and v_delivered and not v_claim_open;';
begin
  v_def := replace(pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure), E'\r', '');
  if position('vendeur-versement-a-la-preparation' in v_def) = 0 then return; end if;   -- déjà rétablie
  v_new := replace(v_def, v_old, v_repl);
  if v_new = v_def then raise exception 'Repère introuvable : retour arrière impossible sans intervention (rien n''a été modifié).'; end if;
  execute v_new;
end $patch$;
commit;

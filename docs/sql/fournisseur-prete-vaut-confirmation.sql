-- « Prête » vaut réponse du fournisseur (demande de la personne, 25 déc. 2026) : quand la part d'Ezial Boutique est
-- marquée prête, les demandes fournisseur encore ouvertes (à envoyer, en attente, à vérifier, sans réponse) passent
-- à « confirmée » (contact manuel) et leurs envois WhatsApp en attente sont annulés. Aucune nouvelle mission de livraison
-- (ensure_supplier_mission ne fait rien quand la mission existe déjà). Idempotent. Retour : voir fournisseur-versement-a-la-prete-retour.sql.
do $mig$
declare d text; n text; marker constant text := 'for r in select sr.id from public.supplier_requests sr';
begin
  d := pg_get_functiondef('ezial_private.trg_supplier_payout_at_ready()'::regprocedure);
  if position('ready_marked' in d) > 0 then return; end if;
  if position(marker in d) = 0 then raise exception 'marqueur introuvable'; end if;
  n := replace(d, marker,
    'update public.supplier_requests set status = ''confirmed'', confirmed_at = coalesce(confirmed_at, now()), contact_mode = coalesce(contact_mode, ''manual''), first_sent_at = coalesce(first_sent_at, now()), updated_at = now() where order_id = v_order and status in (''to_send'', ''awaiting_reply'', ''needs_review'', ''no_reply'');' || chr(10) ||
    '  update public.supplier_outbound set status = ''skipped'', last_error = ''ready_marked'' where request_id in (select id from public.supplier_requests where order_id = v_order) and status in (''pending'', ''sending'');' || chr(10) ||
    '  ' || marker);
  execute n;
end $mig$;

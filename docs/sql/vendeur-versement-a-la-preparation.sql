-- ============================================================================
-- Vendeurs : l'argent de la part devient VERSABLE quand la commande est marquée « prête » (au lieu d'attendre la livraison).
--
-- Pourquoi : verser dès la préparation évite qu'un vendeur n'ait plus le stock ou ne livre pas, et aligne les vendeurs sur les fournisseurs
-- (payés quand le livreur est en route). Une part de LIVRAISON passe de « en attente » à « disponible » dès que order_shops.status = 'ready',
-- toujours à condition que : le paiement du client soit confirmé, aucune réclamation ne soit ouverte, la part ne soit pas annulée.
-- Inchangé : retrait en boutique (admin_confirm_pickup / pickup_auto_eligible), commandes annulées, mise en attente en cas de réclamation,
-- versement lui-même (payouts_prepare_due, interrupteur payouts_enabled toujours éteint, moyen = moyen de paiement initial de l'acheteur).
-- Modification de ezial_private.refresh_order_shop_eligibility par remplacement de texte : la migration s'arrête sans rien changer si le repère
-- n'est pas trouvé exactement une fois. Les parts DÉJÀ prêtes mais non livrées deviennent disponibles au prochain événement de leur commande
-- (ou immédiatement : voir la dernière instruction). Retour arrière : vendeur-versement-a-la-preparation-retour.sql. Une seule transaction.
-- ============================================================================
begin;

do $patch$
declare v_def text; v_new text;
  v_old text := 'v_ok := v_paid and v_delivered and not v_claim_open;';
  v_repl text := E'-- Part de livraison prête : versable sans attendre la livraison (voir vendeur-versement-a-la-preparation.sql).\n  v_ok := v_paid and (v_delivered or (os.fulfillment_type = ''delivery'' and os.status = ''ready'')) and not v_claim_open;';
begin
  v_def := replace(pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure), E'\r', '');
  if position('vendeur-versement-a-la-preparation' in v_def) > 0 then return; end if;   -- déjà appliquée
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'refresh_order_shop_eligibility a changé : repère introuvable (exactement une fois). Rien n''a été modifié.';
  end if;
  v_new := replace(v_def, v_old, v_repl);
  execute v_new;
end $patch$;

commit;

-- Parts déjà prêtes : mise à jour immédiate de leur état (sans effet si aucune).
select ezial_private.refresh_order_shop_eligibility(os.id) from public.order_shops os where os.status = 'ready' and os.fulfillment_type = 'delivery';

-- Vérification (1 ligne « ok » à true) :
select 'versable dès « prête »' as controle, position('vendeur-versement-a-la-preparation' in pg_get_functiondef('ezial_private.refresh_order_shop_eligibility(uuid)'::regprocedure)) > 0 as ok;

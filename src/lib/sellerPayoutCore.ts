// Versements vendeurs : automatiques, jamais demandés (docs/sql/versements-automatiques-vendeurs.sql).
// Règle réelle côté serveur : une vente devient versable quand la commande est payée (paiement confirmé)
// et que la part de la boutique est prête, sans réclamation ouverte (refresh_order_shop_eligibility) ;
// elle est alors versée sur le compte validé du même moyen de paiement (payouts_prepare_due).
export const AUTO_PAYOUT_TEXT =
  'Chaque vente est versée automatiquement sur votre compte Wave ou Orange Money dès que la commande est payée et prête, sauf réclamation en cours. Aucune demande à faire.';

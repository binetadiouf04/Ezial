// Codes promo en pourcentage : la remise ne porte que sur les lignes à prix normal (règle de la personne, 15 déc. 2026).
// Un article déjà remisé (prix payé < prix d'origine, promotion produit en cours) garde son prix promo. Codes à montant
// fixe : inchangés. Même calcul que ezial_private.promotion_compute (docs/sql/promo-pourcentage-prix-normal.sql) ; le
// serveur reste seul juge du montant (promotions_preview, puis create_order), ce fichier sert à expliquer et à vérifier
// que le site affiche la même chose.

export const PERCENT_CODE_ALL_DISCOUNTED_MESSAGE = 'Ce code ne s’applique pas aux articles déjà en promotion.';
/** Même texte, apostrophe droite, tel que renvoyé par la base. */
export const PERCENT_CODE_ALL_DISCOUNTED_SERVER_MESSAGE = "Ce code ne s'applique pas aux articles déjà en promotion.";
export const PERCENT_CODE_PARTIAL_NOTE = 'Les articles déjà en promotion gardent leur prix promo.';

/** Ligne déjà remisée : prix unitaire payé inférieur au prix d'origine (même règle que create_order). */
export function isDiscountedLine(line) {
  const unit = Number(line?.unitPrice);
  const original = Number(line?.originalUnitPrice);
  return Number.isFinite(unit) && Number.isFinite(original) && unit < original;
}

/**
 * Remise d'un code promo sur des lignes { lineTotal, discounted, targeted? }.
 * promo : { kind: 'percent' | 'fixed', value, minAmount?, maxDiscount? }.
 * Renvoie { ok, discount, eligibleAmount, targetedAmount, excludedDiscounted, message }.
 */
export function promoCodeDiscount(promo, lines) {
  const list = (Array.isArray(lines) ? lines : []).map((l) => ({
    lt: Math.max(0, Number(l?.lineTotal) || 0),
    discounted: !!l?.discounted,
    targeted: l?.targeted !== false,
  }));
  const percent = promo?.kind === 'percent';
  const targetedAmount = list.filter((l) => l.targeted).reduce((s, l) => s + l.lt, 0);
  const eligibleAmount = list.filter((l) => l.targeted && !(percent && l.discounted)).reduce((s, l) => s + l.lt, 0);
  const excludedDiscounted = percent && list.some((l) => l.targeted && l.discounted && l.lt > 0);
  const fail = (message) => ({ ok: false, discount: 0, eligibleAmount, targetedAmount, excludedDiscounted, message });
  if (targetedAmount <= 0) return fail('Aucun article de votre panier n’est concerné par ce code.');
  const min = Math.max(0, Number(promo?.minAmount) || 0);
  if (targetedAmount < min) return fail('Minimum non atteint.');
  if (eligibleAmount <= 0) return fail(PERCENT_CODE_ALL_DISCOUNTED_MESSAGE);
  const value = Number(promo?.value) || 0;
  let discount;
  if (percent) {
    const cap = promo?.maxDiscount == null ? eligibleAmount : Number(promo.maxDiscount);
    discount = Math.min(Math.round((eligibleAmount * value) / 100), cap, eligibleAmount);
  } else {
    discount = Math.min(Math.round(value), eligibleAmount);
  }
  return { ok: true, discount, eligibleAmount, targetedAmount, excludedDiscounted, message: null };
}

/** Note affichée sous un code en pourcentage appliqué quand le panier contient des articles déjà remisés ('' sinon). */
export function percentCodeNote(kind, lines) {
  if (kind !== 'percent') return '';
  return (Array.isArray(lines) ? lines : []).some((l) => !!l?.discounted) ? PERCENT_CODE_PARTIAL_NOTE : '';
}

/** Message du serveur rendu avec l'apostrophe typographique du site (texte identique sinon). */
export function promoMessageForDisplay(message) {
  if (message === PERCENT_CODE_ALL_DISCOUNTED_SERVER_MESSAGE) return PERCENT_CODE_ALL_DISCOUNTED_MESSAGE;
  return message;
}

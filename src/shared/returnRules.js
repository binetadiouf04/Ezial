// Règles de retour (demande de la personne, 1er janv. 2027) : une seule source pour le formulaire, les pages d'aide, les CGV
// et l'admin. La livraison n'est jamais remboursée ; 1 000 FCFA de frais de retour, sauf erreur de notre part vérifiée ;
// le remboursement part seulement quand l'article est récupéré.
export const RETURN_FEE_FCFA = 1000;
export const RETURN_FEE_LABEL = '1 000 FCFA';
/** Les demandes faites avant cette date gardent l'ancienne règle (sans frais de retour). */
export const RETURN_FEE_SINCE = '2027-01-01T20:00:00Z';

export const RETURN_RULES = [
  { title: 'La livraison n’est pas remboursée', text: 'Dans tous les cas : le livreur s’est déplacé.' },
  { title: `${RETURN_FEE_LABEL} de frais de retour`, text: 'Un livreur revient chercher l’article. Ces frais sont retirés de votre remboursement.' },
  { title: 'Pas de frais de retour si l’erreur vient de nous', text: 'Mauvais article, mauvaise taille ou couleur envoyée, article abîmé : Ezial vérifie.' },
  { title: 'Cosmétiques et lingerie : ni repris ni échangés', text: 'Sauf si l’erreur vient de nous.' },
  { title: 'Parfums : repris s’ils ne sont pas ouverts', text: 'Un parfum ouvert n’est pas repris, sauf si l’erreur vient de nous.' },
  { title: 'Remboursement après récupération', text: 'L’argent part une fois l’article récupéré par le livreur.' },
];

const OUR_FAULT = new Set(['Erreur de couleur ou de modèle reçu', 'Article défectueux ou endommagé', 'Article non conforme à la description', 'Erreur dans les articles reçus', 'Commande non reçue']);

/** Le motif annonce une erreur de notre part (mauvais article, article abîmé…). */
export function isOurFault(motif) {
  return OUR_FAULT.has(String(motif ?? '').trim());
}

/**
 * Cosmétiques et lingerie : ni repris ni échangés, sauf erreur de notre part (demande de la personne, 1er janv. 2027).
 * Les appareils de beauté et les pyjamas n'en font pas partie.
 */
export function isFinalSale(category, subcategory) {
  if (category === 'beaute') return subcategory !== 'appareils-beaute';
  if (category === 'lingerie') return subcategory !== 'pyjamas';
  return category === 'enfants' && subcategory === 'cosmetiques';
}
/** Parfums, huiles, brumes et encens : repris seulement s'ils ne sont pas ouverts, sauf erreur de notre part. */
export function isUnopenedOnly(category) {
  return category === 'parfums';
}
export const FINAL_SALE_TITLE = 'Ni repris ni échangé';
export const FINAL_SALE_TEXT = 'Par hygiène, les cosmétiques et la lingerie ne sont ni repris ni échangés, sauf si l’erreur vient de nous.';

/** Frais proposés à l'admin (il décide) : aucun si le motif annonce une erreur de notre part ou si la demande est plus ancienne que la règle. */
export function suggestedReturnFee(motif, createdAt) {
  if (isOurFault(motif)) return 0;
  return Date.parse(createdAt ?? '') >= Date.parse(RETURN_FEE_SINCE) ? RETURN_FEE_FCFA : 0;
}

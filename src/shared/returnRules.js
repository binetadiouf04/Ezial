// Règles de retour (demande de la personne, 1er janv. 2027) : une seule source pour le formulaire, les pages d'aide, les CGV
// et l'admin. La livraison n'est jamais remboursée ; 1 000 FCFA de frais de retour, sauf erreur de notre part vérifiée ;
// le remboursement part seulement quand l'article est récupéré.
export const RETURN_FEE_FCFA = 1000;
export const RETURN_FEE_LABEL = '1 000 FCFA';
/** Les demandes faites avant cette date gardent l'ancienne règle (sans frais de retour). */
export const RETURN_FEE_SINCE = '2027-01-02T00:00:00Z';

export const RETURN_RULES = [
  { title: 'La livraison n’est pas remboursée', text: 'Dans tous les cas : le livreur s’est déplacé.' },
  { title: `${RETURN_FEE_LABEL} de frais de retour`, text: 'Un livreur revient chercher l’article. Ces frais sont retirés de votre remboursement.' },
  { title: 'Pas de frais de retour si l’erreur vient de nous', text: 'Mauvais article, mauvaise taille ou couleur envoyée, article abîmé : Ezial vérifie.' },
  { title: 'Remboursement après récupération', text: 'L’argent part une fois l’article récupéré par le livreur.' },
];

const OUR_FAULT = new Set(['Erreur de couleur ou de modèle reçu', 'Article défectueux ou endommagé', 'Article non conforme à la description', 'Erreur dans les articles reçus', 'Commande non reçue']);

/** Frais proposés à l'admin (il décide) : aucun si le motif annonce une erreur de notre part ou si la demande est plus ancienne que la règle. */
export function suggestedReturnFee(motif, createdAt) {
  if (OUR_FAULT.has(String(motif ?? '').trim())) return 0;
  return Date.parse(createdAt ?? '') >= Date.parse(RETURN_FEE_SINCE) ? RETURN_FEE_FCFA : 0;
}

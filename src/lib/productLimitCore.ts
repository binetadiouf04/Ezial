// Quota de produits publiés (Free 15, Ezial Plus 45 : src/shared/plans.js). La base refuse la publication
// au-delà (enforce_product_limit) mais accepte toujours un brouillon.

/** Vrai si l'erreur vient du quota de produits publiés (ancien et nouveau message serveur). */
export function isProductLimitError(message: string | null | undefined): boolean {
  return /Limite de (\d+ )?produits publiés atteinte/i.test(message ?? '');
}

export const PRODUCT_LIMIT_DRAFT_MESSAGE =
  'Quota de produits publiés atteint. Enregistrez-le en brouillon : vous le publierez dès qu’une place se libère.';

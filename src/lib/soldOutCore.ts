// « Marquer épuisé » / « Remettre en stock » depuis la liste des produits (Ezial Pro › Produits).
// Code pur, testé par src/lib/soldOutCore.test.mjs.

export interface VariantStock { id: string; stock: number }

/** Ce qu'il faut remettre après un « épuisé » : variantes regroupées par quantité, sans celles déjà à 0. */
export function stockGroupsToRestore(variants: VariantStock[]): { stock: number; ids: string[] }[] {
  const groups = new Map<number, string[]>();
  for (const v of variants) {
    if (!(v.stock > 0)) continue;
    groups.set(v.stock, [...(groups.get(v.stock) ?? []), v.id]);
  }
  return [...groups].map(([stock, ids]) => ({ stock, ids }));
}

/** Bouton à afficher sur une ligne : seulement pour un produit en vente. */
export function stockActionFor(status: string, stock: number): 'sold_out' | 'restock' | null {
  if (status !== 'active') return null;
  return stock > 0 ? 'sold_out' : 'restock';
}

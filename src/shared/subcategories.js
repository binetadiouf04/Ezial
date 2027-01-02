// Un produit appartient-il à cette rubrique ? Même règle pour le site et le HTML statique.
// « Parfums » (28 déc. 2026) montre TOUS les parfums : mixtes, femme, homme, et ceux publiés sans rubrique ;
// jamais les huiles et brumes ni les encens et bougies, qui ont la leur.
const PERFUME_SUBCATEGORIES = new Set(['', 'parfums', 'parfums-femme', 'parfums-homme']);

export function inSubcategory(product, categoryId, subId) {
  if (product.category !== categoryId) return false;
  if (!subId) return true;
  if (categoryId === 'parfums' && subId === 'parfums') return PERFUME_SUBCATEGORIES.has(product.subcategory ?? '');
  // Parfum mixte (rubrique « Parfums ») : visible chez Femme et chez Homme (demande de la personne, 2 janv. 2027).
  if (categoryId === 'parfums' && product.subcategory === 'parfums' && (subId === 'parfums-femme' || subId === 'parfums-homme')) return true;
  return product.subcategory === subId;
}

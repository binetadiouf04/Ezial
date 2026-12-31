// Espace vendeur > Produits : retrouver un article par sa référence, son nom, sa catégorie ou une couleur (demande de la personne, 31 déc. 2026).
const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim();

export interface SearchableProduct { reference: string; name: string; category: string; variants?: { attributes?: Record<string, string> | null }[] }

/** Tous les mots tapés doivent s'y trouver, dans n'importe quel ordre, sans tenir compte des accents ni des majuscules.
 * Référence : entière (« EZ-EZI-0182 ») ou seulement son numéro (« 0182 », « 182 »). */
export function matchesProductSearch(product: SearchableProduct, query: string, categoryLabel = ''): boolean {
  const words = plain(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const options = (product.variants ?? []).flatMap((v) => Object.values(v.attributes ?? {}));
  const text = plain([product.reference, product.name, product.category, categoryLabel, ...options].join(' '));
  // Pluriels tapés : « robes » retrouve « Robe ».
  return words.every((w) => text.includes(w) || (w.length > 3 && w.endsWith('s') && text.includes(w.slice(0, -1))));
}

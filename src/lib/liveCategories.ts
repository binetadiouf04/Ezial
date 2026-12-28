// Rubriques affichées dans les menus : seulement celles qui ont au moins un produit (audit du 28 déc. 2026 : « Chaussures »,
// « Sacs »… menaient à des pages vides). Elles reviennent seules dès qu'une boutique publie un produit. Leurs pages restent
// accessibles. Catalogue pas encore chargé : tout est affiché. « Tissus » reste toujours visible (demande de la personne).
export interface MenuCategory { id: string; label: string; subcategories: { id: string; label: string }[] }
interface MenuProduct { category: string; subcategory?: string }

const ALWAYS_SHOWN = new Set(['tissus']);

/** `keepSub` : sous-catégorie ouverte, gardée même vide pour ne pas faire disparaître l'onglet où l'on se trouve. */
export function withProducts<T extends MenuCategory>(categories: readonly T[], products: readonly MenuProduct[], keepSub?: string): T[] {
  if (products.length === 0) return [...categories];
  const live = new Set(products.flatMap((p) => [p.category, `${p.category}/${p.subcategory ?? ''}`]));
  return categories
    .filter((c) => categories.length === 1 || live.has(c.id) || ALWAYS_SHOWN.has(c.id))
    .map((c) => ({ ...c, subcategories: c.subcategories.filter((s) => s.id === keepSub || live.has(`${c.id}/${s.id}`)) }));
}

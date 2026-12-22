// Tri des listes de produits (boutique, catégorie, recherche) — fonctions pures testées par productSort.test.mjs.
// « Sélection variée » (choix par défaut) mélange les boutiques / sous-catégories ; « Plus récents » et « Plus anciens »
// sont STRICTEMENT chronologiques, sans aucun mélange (demande de la personne, 22 déc. 2026).

export const SORT_VARIED = 'melange';

/** Produits triés par date de création. Un produit sans date connue passe toujours en dernier, dans les deux sens. */
export function sortByDate<T extends { createdAt?: string }>(list: readonly T[], direction: 'desc' | 'asc'): T[] {
  const time = (p: T): number => { const t = p.createdAt ? Date.parse(p.createdAt) : NaN; return Number.isFinite(t) ? t : NaN; };
  const dated = list.filter((p) => !Number.isNaN(time(p)));
  const undated = list.filter((p) => Number.isNaN(time(p)));
  dated.sort((a, b) => (direction === 'desc' ? time(b) - time(a) : time(a) - time(b)));
  return [...dated, ...undated];
}

export const DATE_SORT_OPTIONS = [
  { id: 'recent', label: 'Plus récents' },
  { id: 'ancien', label: 'Plus anciens' },
] as const;

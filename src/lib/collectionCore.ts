// Collections d'événements (Korité, Tabaski…) : fonctions pures, testées par collectionCore.test.mjs.

/** Adresse d'une collection à partir de son titre : minuscules, sans accents, tirets (3 à 60 caractères). */
export function collectionSlugFromTitle(title: string): string {
  const base = title
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 50).replace(/-+$/g, '');
  const slug = base.length >= 3 ? base : `collection-${base || 'evenement'}`.slice(0, 50);
  return slug;
}

/** Déplace un élément d'une position (−1 vers le haut, +1 vers le bas) sans modifier le tableau d'origine. */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

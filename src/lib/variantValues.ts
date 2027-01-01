// Valeurs de variantes saisies librement par le vendeur — code pur, testé par
// src/lib/variantValues.test.mjs.
//
// Aucune liste ne peut prévoir toutes les couleurs, teintes, contenances et
// senteurs : le vendeur écrit les siennes, dans toutes les catégories. Chacune
// est une variante comme une autre, avec son propre stock.

/** Montres : les combinaisons (« Cadran blanc / Bracelet noir ») sont des couleurs, jamais des imprimés. */
export function allowsCustomColorCombos(categoryId: string, subId: string): boolean {
  return categoryId === 'bijoux' && subId === 'montres';
}

export const CUSTOM_COLOR_MAX_LENGTH = 40;

/**
 * Nettoie une combinaison saisie : espaces superflus retirés, « / » espacé,
 * première lettre en majuscule. Retourne null si la valeur est vide, trop
 * longue ou contient « | » (séparateur interne des lignes de stock).
 */
export function normalizeCustomColor(raw: string): string | null {
  const value = raw
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, ' / ')
    .trim();
  if (!value || value.includes('|') || value.length > CUSTOM_COLOR_MAX_LENGTH) return null;
  if (!/[\p{L}\p{N}]/u.test(value)) return null;
  // Majuscule au début de chaque partie : « Cadran blanc / Bracelet noir ».
  return value
    .split(' / ')
    .map((part) => part.charAt(0).toLocaleUpperCase('fr-FR') + part.slice(1))
    .join(' / ');
}

/** Ajoute la combinaison si elle n'existe pas déjà (comparaison sans casse ni accents). */
export function addCustomColor(current: string[], raw: string): { values: string[]; added: string | null } {
  const value = normalizeCustomColor(raw);
  if (!value) return { values: current, added: null };
  const key = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (current.some((v) => key(v) === key(value))) return { values: current, added: null };
  return { values: [...current, value], added: value };
}

/** Libellé et exemple du champ « écrire sa propre couleur », selon l'article. */
export function customColorTexts(categoryId: string, subId: string): { label: string; placeholder: string } {
  if (allowsCustomColorCombos(categoryId, subId)) return { label: 'Autre combinaison (stock séparé) :', placeholder: 'Ex. Cadran blanc / Bracelet noir' };
  if (categoryId === 'beaute' && subId === 'maquillage') return { label: 'Une teinte manque ? Écrivez-la :', placeholder: 'Ex. 330N, Brun espresso' };
  return { label: 'Une couleur manque ? Écrivez-la :', placeholder: 'Ex. Rose thé' };
}

/** Même nom, à la casse et aux accents près, dans une liste (« rouge vif » retrouve « Rouge vif »). */
export function findSameName(list: string[], raw: string): string | undefined {
  const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return list.find((v) => key(v) === key(raw));
}

export type MeasureUnit = 'ml' | 'g';

/** Contenance ou poids saisi (« 6 », « 7.5 ml », « 1 l », « 50 g », « 1 kg ») → « 6 ml », « 7,5 ml », « 1000 ml », « 50 g » ; null si illisible. */
export function normalizeVolume(raw: string, unit: MeasureUnit = 'ml'): string | null {
  const m = /^(\d{1,5}(?:[.,]\d{1,2})?)\s*(ml|cl|l|g|kg)?$/i.exec(raw.trim());
  if (!m) return null;
  const [factor, out] = ({ ml: [1, 'ml'], cl: [10, 'ml'], l: [1000, 'ml'], g: [1, 'g'], kg: [1000, 'g'] } as const)[(m[2] ?? unit).toLowerCase() as 'ml' | 'cl' | 'l' | 'g' | 'kg'];
  const n = Math.round(Number(m[1].replace(',', '.')) * factor * 100) / 100;
  return n > 0 && n <= 100_000 ? `${String(n).replace('.', ',')} ${out}` : null;
}

const isGram = (v: string): boolean => /\d\s*k?g$/i.test(v.trim());
const measureNumber = (v: string): number => Number((/\d+(?:[.,]\d+)?/.exec(v)?.[0] ?? '0').replace(',', '.')) * (/\d\s*(l|kg)$/i.test(v.trim()) ? 1000 : 1);

/** De la plus petite à la plus grande : les ml, puis les grammes. */
export function sortVolumes(values: string[]): string[] {
  return [...new Set(values)].sort((a, b) => Number(isGram(a)) - Number(isGram(b)) || measureNumber(a) - measureNumber(b) || a.localeCompare(b));
}

/** Titre montré à la cliente : « Volume » en grammes se lit « Poids » (la clé enregistrée ne change pas). */
export function optionTitle(name: string, values: string[]): string {
  return name === 'Volume' && values.length > 0 && values.every(isGram) ? 'Poids' : name === 'Volume' && values.some(isGram) ? 'Contenance' : name;
}

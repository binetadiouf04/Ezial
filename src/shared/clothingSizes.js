// Systèmes de tailles des vêtements (demande de la personne, 16 déc. 2026).
// Les tailles sont enregistrées telles quelles (jamais converties d'un système
// à l'autre : les correspondances varient selon les fabricants). Les anciennes
// valeurs (« XXL », « Taille standard ») restent valables et s'affichent.

const range = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => String(from + i * step));

// « Lettres » (avec « Taille standard ») est affiché par défaut ; les formats numériques et combinés sont
// regroupés sous « Autres formats » (choix de la personne, 16 déc. 2026). « Taille unique » n'est plus proposée.
export const SIZE_SYSTEMS = [
  { id: 'lettres', label: 'Lettres', sizes: ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL', 'Taille standard'] },
  { id: 'eu', label: 'EU / Turquie', sizes: range(32, 60, 2) },
  { id: 'jeans', label: 'Jeans', sizes: range(24, 50) },
  { id: 'combinees', label: 'Combinées', sizes: ['XS/S', 'S/M', 'M/L', 'L/XL', 'XL/2XL', '2XL/3XL', '34/36', '36/38', '38/40', '40/42', '42/44', '44/46', '46/48'] },
];

/** Formats rangés dans le menu « Autres formats ». */
export const OTHER_SIZE_SYSTEM_IDS = ['eu', 'jeans', 'combinees'];

/** Valeurs d'anciennes fiches qui ne sont plus proposées : conservées et affichées. */
export const LEGACY_CLOTHING_SIZES = ['XXL', 'Taille unique'];

export const ALL_CLOTHING_SIZES = [...new Set([...SIZE_SYSTEMS.flatMap((s) => s.sizes), ...LEGACY_CLOTHING_SIZES])];

// Soutiens-gorge (demande de la personne, 22 déc. 2026) : toujours « tour de dos + bonnet » collés, sans espace
// (42D, 44D, 52F), jamais mélangés avec les tailles de vêtements. Tailles enregistrées telles quelles, jamais converties
// d'un système à l'autre. Une taille hors de cette liste reste possible (taille personnalisée), sous le même format.
export const BRA_BANDS = range(32, 60, 2);
export const BRA_CUPS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export const BRA_SIZES = BRA_BANDS.flatMap((band) => BRA_CUPS.map((cup) => `${band}${cup}`));
const BRA_SIZE_RE = /^(\d{2,3})\s*([A-Za-z]{1,2})$/;
/** Remet une taille de soutien-gorge au format « nombre + bonnet » (« 42 d » → « 42D ») ; null si ce n'en est pas une. */
export function normalizeBraSize(input) {
  const m = String(input ?? '').trim().match(BRA_SIZE_RE);
  return m ? `${m[1]}${m[2].toUpperCase()}` : null;
}

// Enfants et bébés (demande de la personne, 23 déc. 2026) : tailles par âge, enregistrées telles quelles
// (« 3-6 mois », « 4 ans »), jamais converties en tailles d'adulte.
export const KIDS_SIZES = ['0-3 mois', '3-6 mois', '6-9 mois', '9-12 mois', '12-18 mois', '18-24 mois', ...range(2, 14).map((n) => `${n} ans`)];
// Chaussures enfants (demande de la personne, 29 déc. 2026) : pointures EU, du premier chausson (16) à l'adolescence (39).
export const KIDS_SHOE_SIZES = range(16, 39);

export const CUSTOM_SIZE_MAX_LENGTH = 20;

const LETTERS = SIZE_SYSTEMS[0].sizes;
const letterRank = (s) => (s === 'XXL' ? LETTERS.indexOf('2XL') : LETTERS.indexOf(s));

/** Système d'une taille (« perso » si elle n'appartient à aucune liste). */
export function sizeSystemOf(size) {
  if (size === 'XXL') return 'lettres';
  const found = SIZE_SYSTEMS.find((s) => s.sizes.includes(size));
  return found ? found.id : 'perso';
}

// Clé de tri : lettres, puis combinées lettres, nombres croissants, combinées
// nombres, taille unique, puis tailles personnalisées (ordre alphabétique).
function sortKey(size) {
  const s = String(size).trim();
  const r = letterRank(s);
  if (r >= 0) return [0, r, ''];
  const pair = s.split('/');
  if (pair.length === 2 && letterRank(pair[0]) >= 0) return [1, letterRank(pair[0]), s];
  if (/^\d+(\.\d+)?$/.test(s)) return [2, Number(s), ''];
  const age = s.match(/^(\d+)(?:-(\d+))?\s*(mois|ans?)$/i);
  if (age) return [2.5, Number(age[1]) * (age[3].toLowerCase() === 'mois' ? 1 : 12) + Number(age[2] ?? 0) / 1000, ''];
  const bra = s.match(/^(\d{2,3})([A-Z]{1,2})$/);
  if (bra) return [2, Number(bra[1]) + 0.5, bra[2].padStart(2, ' ')];
  if (pair.length === 2 && /^\d+$/.test(pair[0])) return [3, Number(pair[0]), s];
  if (s === 'Taille unique' || s === 'Taille standard') return [4, 0, s];
  return [5, 0, s.toLocaleLowerCase('fr')];
}

/** Trie des tailles dans l'ordre naturel, sans les modifier. */
export function sortSizes(values) {
  return [...values].sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    for (let i = 0; i < 3; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });
}

/** Nettoie une taille personnalisée ; renvoie null si elle n'est pas acceptable. */
export function normalizeCustomSize(input) {
  const s = String(input ?? '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > CUSTOM_SIZE_MAX_LENGTH) return null;
  if (/[<>{}\[\];"\\]/.test(s)) return null;
  // Même taille qu'une valeur des listes, à la casse près : on reprend celle de la liste.
  const known = ALL_CLOTHING_SIZES.find((k) => k.toLowerCase() === s.toLowerCase());
  return known ?? s;
}

// Aperçu des motifs et imprimés (pastilles rondes de la fiche produit) — code
// pur, testé par src/lib/patternPreview.test.mjs. Utilisé par
// src/components/PatternSwatch.tsx.
//
// Une pastille montre l'image du motif fournie par le vendeur quand elle existe.
// Sinon, un aperçu dessiné en CSS évoque le motif d'après son nom (Léopard,
// Rayures, Wax…). Un nom inconnu reçoit un aperçu neutre et sobre (fines
// diagonales beige sur crème) : jamais une fausse image du produit.

export interface PatternPreview {
  /** Valeur CSS `background` (dégradés ou petit dessin SVG intégré), sans aucune image externe. */
  background: string;
  /** Valeur CSS `background-size` correspondante. */
  backgroundSize?: string;
  /** Motif reconnu d'après le nom (false = aperçu neutre). */
  known: boolean;
}

/** Minuscules, sans accents ni ponctuation : « Floral / fleurs » → « floral fleurs ». */
export function normalizePatternName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type Def = { keys: string[]; background: string; backgroundSize?: string };

// Échantillons = photos de tissu de la planche fournie par la personne (public/patterns/*.webp, 160 px).
// On ne montre une image que pour les motifs qui figurent sur cette planche : un motif sans photo
// (anciens Tigre / Géométrique / Abstrait) garde l'aperçu neutre,
// jamais un dessin inventé. Ajouter une photo = ajouter une ligne ci-dessous.
const photo = (file: string): Pick<Def, 'background' | 'backgroundSize'> => ({ background: `url("/patterns/${file}.webp") center no-repeat`, backgroundSize: 'cover' });

// Ordre important : le premier mot-clé trouvé l'emporte (« Wax léopard » → léopard).
const DEFS: Def[] = [
  { keys: ['leopard', 'guepard', 'panthere'], ...photo('leopard') },
  { keys: ['zebre'], ...photo('zebre') },
  { keys: ['serpent', 'python', 'reptile'], ...photo('serpent') },
  { keys: ['croco*', 'alligator', 'caiman'], ...photo('crocodile') },
  { keys: ['tie dye', 'tiedye'], ...photo('tiedye') },
  { keys: ['multicolore', 'multi*'], ...photo('multicolore') },
  { keys: ['floral', 'fleur'], ...photo('floral') },
  { keys: ['pois', 'dot'], ...photo('pois') },
  { keys: ['carreau', 'vichy', 'tartan', 'ecossais'], ...photo('carreaux') },
  { keys: ['rayure', 'raye'], ...photo('rayures') },
  // Ancien motif « Wax / imprimé africain » : plus proposé, mais les anciennes fiches gardent leur aperçu.
  { keys: ['wax', 'africain', 'bogolan', 'kente', 'bazin', 'ankara'], ...photo('wax') },
];

/** Aperçu neutre pour un motif au nom inconnu : fines diagonales beige sur crème. */
export const NEUTRAL_PATTERN_PREVIEW: PatternPreview = {
  background: 'repeating-linear-gradient(45deg, #D8C6C2 0 1.5px, #F8F3EE 1.5px 5px)',
  known: false,
};

// Mot-clé : mot entier, éventuellement au pluriel ou au féminin (une lettre de
// plus : « rayures », « rayée ») ; « xxx* » = début de mot (« géométrique ») ;
// avec une espace = expression entière (« tie dye »). « Poison » n'est donc pas
// « pois », ni « marine » des rayures.
function matchesKey(normalized: string, words: string[], key: string): boolean {
  if (key.includes(' ')) return ` ${normalized} `.includes(` ${key} `);
  if (key.endsWith('*')) return words.some((w) => w.startsWith(key.slice(0, -1)));
  return words.some((w) => w === key || (w.startsWith(key) && w.length - key.length <= 1));
}

export function patternPreview(name: string): PatternPreview {
  const n = normalizePatternName(name);
  if (n === '') return NEUTRAL_PATTERN_PREVIEW;
  const words = n.split(' ');
  for (const def of DEFS) {
    if (def.keys.some((k) => matchesKey(n, words, k))) {
      return { background: def.background, backgroundSize: def.backgroundSize, known: true };
    }
  }
  return NEUTRAL_PATTERN_PREVIEW;
}

/** Nom d'option de motif : « Motif », « Motif / Imprimé », « Imprimé », « Imprimés »… */
export function isPatternOptionName(optionName: string): boolean {
  const n = normalizePatternName(optionName);
  return n.startsWith('motif') || n.startsWith('imprime');
}

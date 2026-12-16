// Aperçu des motifs et imprimés (pastilles rondes de la fiche produit) — code
// pur, testé par src/lib/patternPreview.test.mjs. Utilisé par
// src/components/PatternSwatch.tsx.
//
// Une pastille montre l'image du motif fournie par le vendeur quand elle existe.
// Sinon, un aperçu dessiné en CSS évoque le motif d'après son nom (Léopard,
// Rayures, Wax…). Un nom inconnu reçoit un aperçu neutre et sobre (fines
// diagonales beige sur crème) : jamais une fausse image du produit.

export interface PatternPreview {
  /** Valeur CSS `background` (dégradés), sans aucune image externe. */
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

// Ordre important : le premier mot-clé trouvé l'emporte (« Wax léopard » → léopard).
const DEFS: Def[] = [
  {
    keys: ['leopard', 'guepard', 'panthere'],
    background:
      'radial-gradient(circle at 25% 30%, #3B2414 0 2px, transparent 2.6px), radial-gradient(circle at 70% 65%, #3B2414 0 2.4px, transparent 3px), radial-gradient(circle at 75% 20%, #6B4423 0 1.6px, transparent 2.2px), #C9954C',
    backgroundSize: '11px 11px',
  },
  { keys: ['tigre'], background: 'repeating-linear-gradient(115deg, #D98A2B 0 5px, #2B1D12 5px 7px)' },
  { keys: ['zebre'], background: 'repeating-linear-gradient(110deg, #F8F3EE 0 4px, #1C1C1C 4px 7px)' },
  {
    keys: ['serpent', 'python', 'croco*', 'reptile'],
    background: 'radial-gradient(circle at 50% 100%, #5E5A3F 0 2.5px, #B8B08A 3px 4.5px, transparent 5px), #8F8763',
    backgroundSize: '8px 6px',
  },
  {
    keys: ['floral', 'fleur'],
    background:
      'radial-gradient(circle at 30% 30%, #F2C14E 0 1.4px, #C2185B 1.8px 4px, transparent 4.5px), radial-gradient(circle at 75% 72%, #F2C14E 0 1.2px, #8C1024 1.6px 3.4px, transparent 3.9px), #F8F3EE',
    backgroundSize: '14px 14px',
  },
  {
    keys: ['pois', 'dot'],
    background: 'radial-gradient(circle, #5A0D1E 0 2px, transparent 2.6px), #F8F3EE',
    backgroundSize: '8px 8px',
  },
  {
    keys: ['carreau', 'vichy', 'tartan', 'ecossais'],
    background: 'linear-gradient(90deg, rgba(140,16,36,0.5) 50%, transparent 50%), linear-gradient(rgba(140,16,36,0.5) 50%, transparent 50%), #F8F3EE',
    backgroundSize: '10px 10px',
  },
  { keys: ['rayure', 'raye'], background: 'repeating-linear-gradient(90deg, #5A0D1E 0 3px, #F8F3EE 3px 6px)' },
  {
    keys: ['geometr*', 'losange', 'chevron', 'zigzag'],
    background: 'linear-gradient(135deg, #5A0D1E 25%, transparent 25%) -5px 0, linear-gradient(225deg, #5A0D1E 25%, transparent 25%) -5px 0, linear-gradient(315deg, #5A0D1E 25%, transparent 25%), linear-gradient(45deg, #5A0D1E 25%, transparent 25%), #D8C6C2',
    backgroundSize: '10px 10px',
  },
  {
    keys: ['tie dye', 'tiedye'],
    background: 'repeating-radial-gradient(circle at 50% 50%, #7B3FA0 0 3px, #2E86C1 3px 6px, #F4D03F 6px 9px, #E0507A 9px 12px)',
  },
  {
    keys: ['wax', 'africain', 'bogolan', 'kente', 'bazin', 'ankara'],
    background: 'repeating-radial-gradient(circle at 50% 50%, #E0A100 0 2px, #1B4F8C 2px 4px, #C0392B 4px 6px, #1E7B4A 6px 8px)',
  },
  {
    keys: ['abstrait', 'graphique', 'camouflage', 'camo'],
    background:
      'radial-gradient(circle at 20% 30%, #8C1024 0 5px, transparent 5.5px), radial-gradient(circle at 75% 25%, #D8C6C2 0 6px, transparent 6.5px), radial-gradient(circle at 55% 80%, #5A0D1E 0 7px, transparent 7.5px), #F2E4D8',
  },
  { keys: ['multicolore', 'multi*'], background: 'conic-gradient(from 0deg, #e0507a, #f4d03f, #3bc4d0, #9c5ab8, #1c8a5b, #e0507a)' },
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

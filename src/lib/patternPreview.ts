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

// Petit échantillon vectoriel intégré (aucune image externe, aucune requête réseau).
const svg = (body: string, w: number, h: number) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`).replace(/\(/g, '%28').replace(/\)/g, '%29')}")`;

// Léopard : rosettes irrégulières (anneaux brisés sombres autour d'un cœur brun) et petites taches.
const LEOPARD = svg(
  "<rect width='24' height='24' fill='#C9954C'/><g fill='#8A5A2B'><ellipse cx='6.5' cy='7' rx='2.6' ry='2.1'/><ellipse cx='17' cy='16.5' rx='2.4' ry='2'/></g>"
  + "<g fill='none' stroke='#2B1A0E' stroke-width='1.6' stroke-linecap='round'><path d='M3.4 6.6a3.4 3 0 0 1 3-3.2'/><path d='M9.8 6.2a3.3 3 0 0 1-1.5 3.6'/><path d='M4.4 9.6a3 3 0 0 0 2.4.9'/>"
  + "<path d='M13.9 15.4a3.2 3 0 0 1 3.4-2.6'/><path d='M20.3 15.8a3.2 3 0 0 1-2 3.6'/><path d='M14.6 18.4l1.1.8'/></g>"
  + "<g fill='#2B1A0E'><circle cx='20.5' cy='5' r='1.2'/><circle cx='11' cy='20.5' r='1'/><circle cx='12.6' cy='11' r='.8'/><circle cx='2.5' cy='16' r='.9'/></g>", 24, 24);
// Zèbre : bandes noires ondulées sur fond crème.
const ZEBRA = svg(
  "<rect width='20' height='20' fill='#F8F3EE'/><g fill='none' stroke='#1C1C1C' stroke-width='2.6' stroke-linecap='round'>"
  + "<path d='M-2 4C4 1 8 8 14 5S20 3 22 4'/><path d='M-2 11C3 8 9 15 15 11S20 10 22 11'/><path d='M-2 18C4 15 8 22 14 19S20 17 22 18'/></g>", 20, 20);
// Serpent : petites écailles en quinconce.
const SNAKE = svg(
  "<rect width='10' height='8' fill='#9A9270'/><g fill='#BDB590' stroke='#4A4630' stroke-width='.7'>"
  + "<path d='M0 4Q2.5 0 5 4Q7.5 0 10 4V8H0Z'/><path d='M-2.5 8Q0 4 2.5 8Q5 4 7.5 8Q10 4 12.5 8'/></g>", 10, 8);
// Crocodile : grandes écailles rectangulaires en relief (reflet clair en haut, ombre en bas).
const CROCODILE = svg(
  "<rect width='18' height='18' fill='#2F3A22'/><g fill='#55623A' stroke='#232B18' stroke-width='1'>"
  + "<rect x='1' y='1' width='7.5' height='7' rx='2'/><rect x='9.5' y='1' width='7.5' height='7' rx='2'/>"
  + "<rect x='-3.5' y='9.5' width='7.5' height='7' rx='2'/><rect x='5' y='9.5' width='8' height='7' rx='2'/><rect x='14' y='9.5' width='7.5' height='7' rx='2'/></g>"
  + "<g fill='#8C9A62' opacity='.75'><rect x='2.2' y='2' width='4.2' height='1.5' rx='.75'/><rect x='10.7' y='2' width='4.2' height='1.5' rx='.75'/><rect x='6.4' y='10.5' width='4.2' height='1.5' rx='.75'/><rect x='15.2' y='10.5' width='3' height='1.5' rx='.75'/></g>", 18, 18);
// Tie-dye : marbrures de couleurs fondues.
const TIE_DYE = svg(
  "<defs><filter id='b' x='-20%' y='-20%' width='140%' height='140%'><feGaussianBlur stdDeviation='3.2'/></filter></defs><rect width='40' height='40' fill='#F4D03F'/>"
  + "<g filter='url(#b)'><circle cx='8' cy='9' r='9' fill='#7B3FA0'/><circle cx='31' cy='8' r='8' fill='#E0507A'/><circle cx='22' cy='27' r='10' fill='#2E86C1'/>"
  + "<circle cx='5' cy='34' r='7' fill='#E0507A'/><circle cx='36' cy='35' r='6' fill='#7B3FA0'/></g>"
  + "<g fill='none' stroke='#F8F3EE' stroke-width='1.2' opacity='.55'><path d='M2 20C10 14 16 24 24 17S36 12 40 16'/><path d='M0 30C8 25 15 33 22 27'/></g>", 40, 40);

// Ordre important : le premier mot-clé trouvé l'emporte (« Wax léopard » → léopard).
const DEFS: Def[] = [
  { keys: ['leopard', 'guepard', 'panthere'], background: `${LEOPARD}, #C9954C`, backgroundSize: '15px 15px' },
  { keys: ['tigre'], background: 'repeating-linear-gradient(115deg, #D98A2B 0 5px, #2B1D12 5px 7px)' },
  { keys: ['zebre'], background: `${ZEBRA}, #F8F3EE`, backgroundSize: '20px 20px' },
  { keys: ['croco*', 'alligator', 'caiman'], background: `${CROCODILE}, #2F3A22`, backgroundSize: '16px 16px' },
  { keys: ['serpent', 'python', 'reptile'], background: `${SNAKE}, #9A9270`, backgroundSize: '9px 7px' },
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
  { keys: ['tie dye', 'tiedye'], background: `${TIE_DYE}, #F4D03F`, backgroundSize: 'cover' },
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

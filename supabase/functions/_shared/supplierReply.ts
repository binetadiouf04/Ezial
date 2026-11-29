// Interprétation PRUDENTE des réponses des fournisseurs (français et wolof usuel), par règles simples.
// Règle d'or : au moindre doute, « ambiguous ». Seul un message net, sans réserve, sans question et sans contradiction
// peut renvoyer « high » ; tout le reste est traité par l'administration. Aucun effet financier n'en découle jamais.
// Extensible : un autre interpréteur (par exemple un modèle d'IA) peut remplacer `interpretSupplierReply` en gardant ce format.

export type SupplierIntent = 'available' | 'unavailable' | 'slot_only' | 'ambiguous';
export interface SupplierInterpretation {
  intent: SupplierIntent;
  confidence: 'high' | 'low';
  slotText: string | null;
  ruleVersion: string;
}

export const RULE_VERSION = 'regles-fr-wo-1';

function normalize(text: string): string {
  return ` ${text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, ' ').replace(/[^a-z0-9?\s:]/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

const has = (t: string, words: string[]) => words.some((w) => t.includes(` ${w} `));

// Ordre des tests : réserves et partiel d'abord (jamais confiant dessus), puis négatif, puis positif.
const HEDGES = ['peut etre', 'je verifie', 'je regarde', 'je vais voir', 'je te dis', 'je vous dis', 'a confirmer', 'pas sur', 'normalement', 'on va voir', 'je ne sais pas', 'je sais pas', 'attends', 'attendez', 'un instant', 'un moment', 'bunt', 'dina xool', 'xaaral', 'xaar'];
const PARTIAL = ['sauf', 'seulement', 'uniquement', 'que 1', 'que 2', 'que un', 'que une', 'une partie', 'pas tout', 'pas toutes', 'pas tous', 'mais', 'par contre', 'en revanche', 'reste', 'il reste', 'juste'];
const NEGATIVE = ['non', 'pas dispo', 'pas disponible', 'indisponible', 'plus de stock', 'plus en stock', 'pas en stock', 'rupture', 'epuise', 'epuisee', 'termine', 'finis', 'fini', 'plus dispo', 'n a plus', 'nâ plus', 'deedeet', 'deedet', 'dedet', 'amul', 'amul ko', 'dama amul', 'dafa jeex', 'jeex na', 'jeex', 'amu', 'amuma'];
const POSITIVE = ['oui', 'ok', 'okay', 'dispo', 'disponible', 'disponibles', 'en stock', 'ca marche', 'c est bon', 'bien recu', 'd accord', 'dacord', 'yes', 'waaw', 'waw', 'am na', 'am naa', 'nekk na', 'mane na', 'baax na', 'baax', 'yaw', 'dis'];

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

export function extractSlot(raw: string): string | null {
  const t = normalize(raw);
  const parts: string[] = [];
  for (const w of ['aujourd hui', 'demain', 'apres demain', 'ce soir', 'ce matin', 'cet apres midi', 'apres midi', 'matin', 'soir', ...WEEKDAYS]) {
    if (t.includes(` ${w} `) && !parts.some((p) => p.includes(w))) parts.push(w === 'aujourd hui' ? "aujourd'hui" : w);
  }
  const hours = t.match(/\b([01]?\d|2[0-3])\s?(?:h|:)\s?([0-5]\d)?\b/g);
  if (hours) for (const h of hours.slice(0, 2)) parts.push(h.replace(/\s/g, '').replace(':', 'h'));
  const text = parts.join(' ').trim();
  return text ? text.slice(0, 120) : null;
}

export function interpretSupplierReply(raw: string): SupplierInterpretation {
  const text = (raw ?? '').slice(0, 2000);
  const t = normalize(text);
  const slotText = extractSlot(text);
  const base = { slotText, ruleVersion: RULE_VERSION };
  if (t.trim().length === 0) return { intent: 'ambiguous', confidence: 'low', ...base };

  const question = t.includes('?');
  const hedged = has(t, HEDGES);
  const partial = has(t, PARTIAL);
  const neg = has(t, NEGATIVE);
  // Les expressions négatives (« pas dispo », « plus en stock ») contiennent des mots positifs : on les retire avant de chercher un « oui ».
  let withoutNeg = t;
  for (const n of [...NEGATIVE].sort((a, b) => b.length - a.length)) withoutNeg = withoutNeg.split(` ${n} `).join('  ');
  const pos = has(withoutNeg, POSITIVE);

  if (question || hedged || partial || (neg && pos)) return { intent: 'ambiguous', confidence: 'low', ...base };
  if (neg) return { intent: 'unavailable', confidence: 'high', ...base };
  if (pos) return { intent: 'available', confidence: 'high', ...base };
  if (slotText) return { intent: 'slot_only', confidence: 'low', ...base };
  return { intent: 'ambiguous', confidence: 'low', ...base };
}

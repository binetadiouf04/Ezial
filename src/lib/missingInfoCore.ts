// Messages « il manque quelque chose » du parcours d'achat (demande de la personne, 29 déc. 2026) : quand la cliente
// oublie une taille, une couleur ou son adresse, on lui dit clairement quoi faire et où, au lieu d'un bouton grisé
// qui donne l'impression que le site ne marche pas. Fonctions pures, testées dans missingInfoCore.test.mjs.

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const OPTION_WORDS: Record<string, string> = {
  taille: 'la taille',
  pointure: 'la pointure',
  couleur: 'la couleur',
  finition: 'la finition',
  'couleur / imprime': 'la couleur',
  'motif / imprime': 'le motif',
  motif: 'le motif',
  volume: 'le volume',
  senteur: 'la senteur',
  longueur: 'la longueur',
  densite: 'la densité',
};

/** « Taille » → « la taille » ; une option inconnue garde son nom entre guillemets. */
export function optionWord(name: string): string {
  return OPTION_WORDS[plain(name)] ?? `l’option «\u00a0${name.trim()}\u00a0»`;
}

/** « a », « a et b », « a, b et c ». */
export function joinFrench(words: string[]): string {
  const list = [...new Set(words)];
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} et ${list[list.length - 1]}`;
}

/** Message affiché quand on ajoute au panier sans avoir tout choisi ; null si rien ne manque. */
export function missingOptionsMessage(optionNames: string[], needsWaist = false): string | null {
  const parts: string[] = [];
  if (optionNames.length > 0) parts.push(`choisissez ${joinFrench(optionNames.map(optionWord))}`);
  if (needsWaist) parts.push('indiquez votre tour de taille');
  if (parts.length === 0) return null;
  const text = parts.join(' et ');
  return `${text[0].toUpperCase()}${text.slice(1)} pour continuer.`;
}

export type LocationProblem = 'idle' | 'requesting' | 'granted' | 'denied' | 'unsupported';

/** Adresse de livraison absente : quoi toucher, selon l'état de la localisation du téléphone. */
export function missingLocationMessage(status: LocationProblem): string {
  if (status === 'requesting') return 'Un instant, nous cherchons votre position.';
  if (status === 'denied' || status === 'unsupported') {
    return 'Votre téléphone n’a pas donné votre position. Touchez «\u00a0Chercher une adresse\u00a0» et écrivez votre quartier.';
  }
  return 'Indiquez où livrer : touchez «\u00a0Ma position\u00a0» ou «\u00a0Chercher une adresse\u00a0».';
}

const FIELD_WORDS: Record<string, string> = {
  firstName: 'votre prénom',
  lastName: 'votre nom',
  phone: 'votre téléphone',
  quartier: 'votre quartier',
  giftRecipientName: 'le nom du destinataire',
  giftRecipientPhone: 'le téléphone du destinataire',
};

export const REQUIRED_FIELD = 'Ce champ est obligatoire.';

/** Résumé des champs à corriger : les champs vides sont nommés, sinon le message précis du premier champ. */
export function fieldErrorsMessage(errors: Record<string, string>): string | null {
  const keys = Object.keys(errors);
  if (keys.length === 0) return null;
  const empty = keys.filter((k) => errors[k] === REQUIRED_FIELD && FIELD_WORDS[k]);
  if (empty.length > 0) return `Il manque ${joinFrench(empty.map((k) => FIELD_WORDS[k]))}.`;
  return errors[keys[0]];
}

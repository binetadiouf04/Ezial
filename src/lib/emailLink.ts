// Liens reçus par e-mail qui ouvrent directement ezial.net (modèles Supabase : invitation, connexion, confirmation,
// mot de passe) : « https://www.ezial.net/pro#token_hash=…&type=invite ». Avant, ils passaient par l'adresse
// *.supabase.co. Les anciens liens (#access_token=…&type=…) continuent de fonctionner.
// Le jeton est après « # » : jamais envoyé au serveur du site ni aux journaux. Il ne sert qu'une fois.
// TypeScript pur (testé par src/lib/emailLink.test.mjs).

export type EmailLinkType = 'invite' | 'magiclink' | 'signup' | 'recovery';
export interface EmailLink { tokenHash: string; type: EmailLinkType }

const TYPES: EmailLinkType[] = ['invite', 'magiclink', 'signup', 'recovery'];

export function parseEmailLink(hash: string): EmailLink | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const tokenHash = params.get('token_hash') ?? '';
  const type = TYPES.find((t) => t === params.get('type'));
  // Jeton Supabase : lettres, chiffres, « _ » et « - » seulement.
  return type && /^[A-Za-z0-9_-]{20,200}$/.test(tokenHash) ? { tokenHash, type } : null;
}

/** Ancien lien de connexion (déjà échangé par supabase-js) : la personne doit aussi arriver dans son espace. */
export function isOldLoginLink(hash: string): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.has('access_token') && params.get('type') === 'magiclink';
}

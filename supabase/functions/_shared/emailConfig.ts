// Réglages d'envoi des e-mails (Resend) : nomme précisément le paramètre manquant ou refusé, sans jamais exposer de
// valeur secrète. Utilisé par email-dispatch ; testé par emailConfig.test.mjs.
//   * RESEND_API_KEY : service de courriel (clé Resend), secret Supabase › Edge Functions › Secrets ;
//   * EMAIL_FROM : adresse d'expédition (« Ezial <commandes@ezial.net> » par défaut), domaine vérifié chez Resend.

export type EmailParam = 'RESEND_API_KEY' | 'EMAIL_FROM';
export interface EmailProblem { param: EmailParam; message: string }

export const DEFAULT_EMAIL_FROM = 'Ezial <commandes@ezial.net>';

const ADDRESS = /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/;

/** Adresse e-mail d'un expéditeur « Nom <adresse> » ou « adresse » ; null si invalide. */
export function senderAddress(from: string): string | null {
  const v = from.trim();
  const m = /^[^<>]*<([^<>]+)>$/.exec(v);
  const addr = (m ? m[1] : v).trim();
  return ADDRESS.test(addr) ? addr : null;
}

/** Problème de réglage avant tout envoi (null si l'envoi peut être tenté). */
export function emailConfigProblem(apiKey: string | undefined | null, from: string | undefined | null): EmailProblem | null {
  if (!(apiKey ?? '').trim()) {
    return { param: 'RESEND_API_KEY', message: 'Service de courriel non configuré : ajoutez le secret RESEND_API_KEY (Supabase › Edge Functions › Secrets).' };
  }
  const f = (from ?? '').trim() || DEFAULT_EMAIL_FROM;
  if (!senderAddress(f)) {
    return { param: 'EMAIL_FROM', message: 'Adresse d’expédition invalide : corrigez le secret EMAIL_FROM (ex. « Ezial <commandes@ezial.net> »).' };
  }
  return null;
}

/** Problème de réglage révélé par une réponse d'erreur de Resend (null si l'erreur ne vient pas des réglages). */
export function resendErrorProblem(status: number, message: string | null | undefined, from: string): EmailProblem | null {
  const m = (message ?? '').toLowerCase();
  const addr = senderAddress(from) ?? from;
  const domain = addr.includes('@') ? addr.split('@')[1] : addr;
  if (m.includes('domain') && (m.includes('not verified') || m.includes('verify'))) {
    return { param: 'EMAIL_FROM', message: `Adresse d’expédition refusée : le domaine ${domain} n’est pas vérifié chez Resend (secret EMAIL_FROM).` };
  }
  if (m.includes('from') && (m.includes('invalid') || m.includes('format'))) {
    return { param: 'EMAIL_FROM', message: 'Adresse d’expédition refusée par Resend : corrigez le secret EMAIL_FROM.' };
  }
  if (status === 401 || (status === 403 && m.includes('api key')) || m.includes('api key is invalid') || m.includes('missing api key')) {
    return { param: 'RESEND_API_KEY', message: 'Service de courriel refusé : la clé RESEND_API_KEY est invalide ou révoquée.' };
  }
  return null;
}

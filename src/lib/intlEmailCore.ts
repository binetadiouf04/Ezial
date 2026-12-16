// E-mails « Votre colis est arrivé » (Admin › International › Commandes) : lecture de la réponse de la fonction serveur
// email-dispatch et exemples de saisie adaptés au pays. Pur, testé par intlEmailCore.test.mjs.

export interface EmailDispatchOutcome { sent: boolean; reason?: string }

const PARAM_LABELS: Record<string, string> = {
  RESEND_API_KEY: 'Service de courriel non configuré : secret RESEND_API_KEY manquant (Supabase › Edge Functions › Secrets).',
  EMAIL_FROM: 'Adresse d’expédition à corriger : secret EMAIL_FROM (domaine vérifié chez Resend).',
};

/** Réponse d'email-dispatch → envoyé ou non, avec le réglage exact en cause (missing : RESEND_API_KEY ou EMAIL_FROM). */
export function emailDispatchOutcome(data: unknown): EmailDispatchOutcome {
  if (!data || typeof data !== 'object') return { sent: true };
  const d = data as { configured?: unknown; missing?: unknown; message?: unknown };
  if (d.configured !== false) return { sent: true };
  const message = typeof d.message === 'string' && d.message.trim() ? d.message.trim() : '';
  const param = typeof d.missing === 'string' ? d.missing : '';
  return { sent: false, reason: message || PARAM_LABELS[param] || PARAM_LABELS.RESEND_API_KEY };
}

/** Exemples affichés dans la saisie de l'arrivée, selon le pays (jamais un exemple français pour le Canada). */
export function arrivalPlaceholders(countryCode: string | null | undefined): { address: string; phone: string } {
  switch (countryCode) {
    case 'CA': return { address: 'Ex. : 1234 rue Sainte-Catherine Ouest, Montréal (QC) H3G 1P1', phone: '+1 514 555 0123' };
    case 'US': return { address: 'Ex. : 125 West 125th Street, New York, NY 10027', phone: '+1 212 555 0123' };
    case 'MA': return { address: 'Ex. : 12 boulevard d’Anfa, Casablanca', phone: '+212 6 12 34 56 78' };
    default: return { address: 'Ex. : 12 rue Poulet, 75018 Paris', phone: '+33 6 12 34 56 78' };
  }
}

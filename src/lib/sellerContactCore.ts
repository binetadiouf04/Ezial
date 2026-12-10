// Contact des vendeuses depuis Ezial Admin et état de leurs informations de
// paiement — code pur (aucun accès réseau), testé par
// src/lib/sellerContactCore.test.mjs.

export type PayoutState = 'ok' | 'pending' | 'missing';

export const PAYOUT_MISSING_MESSAGE =
  'Bonjour, c’est Ezial. Pensez à renseigner vos informations de paiement dans Ezial Pro pour recevoir vos versements.';

/**
 * Numéro au format WhatsApp (chiffres seuls, indicatif compris, sans « + »).
 * Un numéro sénégalais à 9 chiffres (7x xxx xx xx ou 33 xxx xx xx) reçoit
 * l'indicatif 221. Renvoie null si le numéro est inutilisable.
 */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.trim().replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  digits = digits.replace(/\D/g, '');
  if (/^(7[0-9]|3[03])\d{7}$/.test(digits)) digits = `221${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function whatsappLink(phone: string | null | undefined, message?: string): string | null {
  const n = whatsappNumber(phone);
  if (!n) return null;
  return message ? `https://wa.me/${n}?text=${encodeURIComponent(message)}` : `https://wa.me/${n}`;
}

export function telLink(phone: string | null | undefined): string | null {
  const n = whatsappNumber(phone);
  return n ? `tel:+${n}` : null;
}

export function mailtoLink(email: string | null | undefined): string | null {
  const e = (email ?? '').trim();
  // Adresses techniques des comptes créés par numéro de téléphone : aucune boîte de réception.
  if (/@sellers\.ezial\.internal$/i.test(e)) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? `mailto:${e}` : null;
}

/** « Paiement renseigné » dès qu'un compte de versement est validé. */
export function payoutState(methods: { status: string }[]): PayoutState {
  if (methods.some((m) => m.status === 'approved')) return 'ok';
  if (methods.some((m) => m.status === 'pending_review')) return 'pending';
  return 'missing';
}

export const PAYOUT_STATE_LABEL: Record<PayoutState, string> = {
  ok: 'Paiement renseigné',
  pending: 'Paiement à valider',
  missing: 'Paiement manquant',
};

export function providerLabel(provider: string): string {
  if (provider === 'wave') return 'Wave';
  if (provider === 'orange_money') return 'Orange Money';
  return provider;
}

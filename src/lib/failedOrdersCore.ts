// Commandes non payées (Admin > Commandes > « Échouées », demande de la personne du 28 déc. 2026). Code pur, testé.
export interface FailedOrderInput {
  id: string;
  createdAt: string;
  status: string;
  phone: string | null;
  customerId: string | null;
}
export interface PaidOrderRef { createdAt: string; phone: string | null; customerId: string | null; orderNumber: string }

const digits = (p: string | null) => (p ?? '').replace(/\D/g, '').slice(-9);

/** Commande payée ENSUITE par la même cliente (même compte ou même téléphone) : vente récupérée, inutile de la relancer. */
export function paidAfterwards(order: FailedOrderInput, paid: readonly PaidOrderRef[]): PaidOrderRef | null {
  const phone = digits(order.phone);
  return paid.find((p) => Date.parse(p.createdAt) > Date.parse(order.createdAt)
    && ((!!order.customerId && p.customerId === order.customerId) || (phone.length === 9 && digits(p.phone) === phone))) ?? null;
}

/** Ce qui s'est passé, sans supposer pourquoi la cliente n'a pas payé. */
export function failedOrderLabel(status: string): string {
  return status === 'cancelled' ? 'Paiement non reçu' : 'En attente de paiement';
}

/** Message voulu par la personne (28 déc. 2026) : on demande ce qui s'est passé et on donne de quoi payer sans rien refaire. */
export function reminderMessage(firstName: string, products: readonly string[], pay: { link: string; total: string }): string {
  const what = products.length > 0 ? ` (${products.join(', ')})` : '';
  return [
    `Bonjour ${firstName}, je vous contacte de la part d'Ezial 😊`.replace('  ', ' '),
    `Nous avons vu que le paiement de votre commande${what} n'a pas abouti. Avez-vous eu un problème au moment de payer ?`,
    `Vous n'avez rien à refaire : voici votre lien pour payer ${pay.total} avec Wave ou Orange Money. Il est valable 24 heures.\n${pay.link}`,
    `Si vous préférez, je peux vous envoyer un code QR à scanner. Et si vous avez choisi de ne pas continuer, dites-le-nous simplement. Bonne journée !`,
  ].join('\n\n');
}

export function paidMessage(firstName: string, link: string): string {
  return `Bonjour ${firstName}, votre paiement est bien reçu, merci ! Votre commande Ezial est confirmée. Suivez-la ici, avec votre code de livraison :\n${link}`.replace('  ', ' ');
}

export function trackingMessage(firstName: string, link: string): string {
  return `Bonjour ${firstName}, voici le suivi de votre commande Ezial, avec votre code de livraison :\n${link}`.replace('  ', ' ');
}

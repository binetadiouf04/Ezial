import { fetchTrackingLink, trackOrder } from './guestCheckout';
import { readTrackingKey } from './guestCheckoutCore';

/**
 * Page de paiement par lien privé (/suivi/…?cle=…) d'une commande de la cliente : elle marche dans n'importe quel
 * navigateur, sans connexion, et ferme Wave avant d'ouvrir Orange Money. null si la commande ne peut pas y être payée
 * (retrait GP, commande déjà payée ou annulée) : l'écran de paiement habituel reste utilisé.
 */
export async function fetchPayLinkPath(supabaseOrderId: string, orderNumber: string): Promise<string | null> {
  try {
    const link = await fetchTrackingLink(supabaseOrderId, orderNumber);
    if (!link) return null;
    const path = link.replace(/^https:\/\/[^/]+/, '');
    const key = readTrackingKey(path);
    if (!key) return null;
    const r = await trackOrder(orderNumber, { key });
    if (typeof r !== 'object' || !r.order.full || r.order.international || !r.order.paymentRequired || r.order.paymentStatus === 'paid' || r.order.status === 'cancelled') return null;
    return path;
  } catch { return null; }
}

import { useEffect } from 'react';
import { useApp, type Order } from '@/store/AppContext';
import { trackOnce } from '@/lib/tracking';
import { isTrackablePurchase } from '@/lib/trackingCore';
import { linesToTrackItems } from '@/lib/trackingItems';

/**
 * ACHAT (GA4 + Meta) : seulement quand la base a confirmé le paiement (jamais sur la simple page de retour de Wave / Orange Money),
 * une seule fois par commande et par appareil. Appelé sur la confirmation ET sur le détail de commande : après le paiement, le
 * client revient sur « /compte/commande/… », où l'achat n'était pas compté (26 déc. 2026). value = articles ; livraison à part.
 */
export function usePurchaseTracking(order: Order | undefined): void {
  const { catalogProducts } = useApp();
  useEffect(() => {
    if (!order || catalogProducts.length === 0 || !isTrackablePurchase(order, Date.now())) return;
    const shipping = Math.max(0, (order.delivery ?? 0) - (order.deliveryDiscount ?? 0)) + (order.urgentFee ?? 0);
    trackOnce(`purchase:${order.id}`, {
      type: 'purchase', transactionId: order.id, items: linesToTrackItems(order.items, catalogProducts), shipping, value: Math.max(0, order.total - shipping),
    });
  }, [order, catalogProducts]);
}

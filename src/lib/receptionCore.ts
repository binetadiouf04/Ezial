// « Comment recevoir votre commande ? » : choix proposés au paiement (module pur, testé par receptionCore.test.mjs).
// Le retrait n'est proposé que pour une boutique qui l'accepte ; la base refuse aussi tout autre cas (create_order).

export interface ReceptionShop { id: string; pickupEnabled?: boolean }
export type Fulfillment = 'delivery' | 'pickup';

/** Mode réel d'une boutique : jamais « retrait » si elle ne l'accepte pas (ou plus), même déjà choisi. */
export function shopReception(shop: ReceptionShop | undefined, chosen: Fulfillment | undefined): Fulfillment {
  return shop?.pickupEnabled && chosen === 'pickup' ? 'pickup' : 'delivery';
}

export interface ReceptionOptions {
  /** « Retrait en boutique » : toutes les boutiques du panier l'acceptent. */
  pickup: boolean;
  /** Plusieurs boutiques : choix boutique par boutique, pour celles qui acceptent le retrait. */
  perShop: string[];
}

export function receptionOptions(shops: ReceptionShop[]): ReceptionOptions {
  const accepting = shops.filter((s) => s.pickupEnabled).map((s) => s.id);
  return { pickup: shops.length > 0 && accepting.length === shops.length, perShop: shops.length > 1 ? accepting : [] };
}

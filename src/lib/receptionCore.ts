// « Comment recevoir votre commande ? » : choix proposés au paiement (module pur, testé par receptionCore.test.mjs).
// Le retrait n'est proposé que pour une boutique qui l'accepte ; la base refuse aussi tout autre cas (create_order).

export interface ReceptionShop { id: string; pickupEnabled?: boolean; /** false = pas d'adresse de retrait enregistrée : aucun livreur ne peut y passer. */ deliverable?: boolean }

/** La boutique a une position : Ezial peut y collecter le colis (create_order refuse la livraison sinon). */
export function isDeliverable(shop: { latitude?: number | null; longitude?: number | null }): boolean {
  return shop.latitude != null && shop.longitude != null;
}

/** Ni livraison ni retrait possibles : on ne laisse pas une cliente remplir toute sa commande pour rien. Boutique inconnue : jamais bloquée. */
export function cannotOrderFrom(shop: { latitude?: number | null; longitude?: number | null; pickupEnabled?: boolean } | undefined): boolean {
  return shop !== undefined && !isDeliverable(shop) && !shop.pickupEnabled;
}
export type Fulfillment = 'delivery' | 'pickup';

/** Mode réel d'une boutique : jamais « retrait » si elle ne l'accepte pas (ou plus), même déjà choisi. */
export function shopReception(shop: ReceptionShop | undefined, chosen: Fulfillment | undefined): Fulfillment {
  return shop?.pickupEnabled && (chosen === 'pickup' || shop.deliverable === false) ? 'pickup' : 'delivery';
}

export interface ReceptionOptions {
  /** « Livraison à Dakar » : au moins une boutique du panier peut être collectée par un livreur. */
  delivery: boolean;
  /** « Retrait en boutique » : toutes les boutiques du panier l'acceptent. */
  pickup: boolean;
  /** Plusieurs boutiques : choix boutique par boutique, pour celles qui acceptent le retrait. */
  perShop: string[];
}

export function receptionOptions(shops: ReceptionShop[]): ReceptionOptions {
  const accepting = shops.filter((s) => s.pickupEnabled).map((s) => s.id);
  return {
    delivery: shops.length === 0 || shops.some((s) => s.deliverable !== false),
    pickup: shops.length > 0 && accepting.length === shops.length,
    perShop: shops.length > 1 ? accepting : [],
  };
}

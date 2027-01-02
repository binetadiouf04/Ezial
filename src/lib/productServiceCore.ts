// Délai de préparation et cadeau, réglés par la vendeuse. Code pur, testé par productServiceCore.test.mjs.
// Le serveur vérifie tout à la commande (docs/sql/cadeau-et-delai.sql).
export const MAX_READY_DAYS = 5;

export interface ServiceProduct { id: string; shopId: string; name: string; stock: number; urgentOk?: boolean; readyDays?: number; giftProductId?: string }
export interface ServiceLine { productId: string; quantity: number }

/** « prêt sous 2 jours » ; vide si la vendeuse n'a pas donné de délai. */
export function readyText(days: number | null | undefined): string {
  return days && days > 0 ? `prêt sous ${days} jour${days > 1 ? 's' : ''}` : '';
}

/** Articles qui empêchent la livraison urgente, et premier jour possible (1 = demain). */
export function slowItems(products: (ServiceProduct | undefined)[]): { names: string[]; readyDays: number; text: string } {
  const slow = products.filter((p): p is ServiceProduct => p !== undefined && p.urgentOk === false);
  const longest = Math.max(0, ...slow.map((p) => p.readyDays ?? 0));
  return { names: [...new Set(slow.map((p) => p.name))], readyDays: Math.max(1, longest), text: readyText(longest) };
}

/** Cadeau réellement disponible avec cet article (même boutique, en vente, et pas déjà pris par le panier). */
export function giftOf<T extends ServiceProduct>(product: ServiceProduct, catalog: readonly T[], cart: readonly ServiceLine[] = []): T | null {
  const gift = product.giftProductId ? catalog.find((p) => p.id === product.giftProductId) : undefined;
  if (!gift || gift.shopId !== product.shopId || gift.id === product.id) return null;
  const taken = cart.filter((l) => l.productId === gift.id).reduce((s, l) => s + l.quantity, 0);
  return gift.stock - taken >= 1 ? gift : null;
}

/** Cadeaux du panier : un exemplaire par commande pour chaque article offert. */
export function cartGifts<T extends ServiceProduct>(cart: readonly ServiceLine[], catalog: readonly T[]): T[] {
  const gifts = new Map<string, T>();
  for (const line of cart) {
    const product = catalog.find((p) => p.id === line.productId);
    const gift = product && giftOf(product, catalog, cart);
    if (gift) gifts.set(gift.id, gift);
  }
  return [...gifts.values()];
}

const GIFT_PREFIX = 'Cadeau offert : ';
/** Nom d'une ligne de commande : le nom actuel de l'article, sauf pour un cadeau, qui garde « Cadeau offert ». */
export function orderItemName(stored: string | undefined, current: string | undefined): string | undefined {
  return stored?.startsWith(GIFT_PREFIX) ? stored : current ?? stored;
}

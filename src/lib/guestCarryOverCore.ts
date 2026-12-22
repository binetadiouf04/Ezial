// Panier et favoris d'un visiteur sans compte : ils partent avec la création du compte (dans ses données serveur), pour être
// retrouvés après la confirmation de l'e-mail, MÊME si le lien s'ouvre dans un autre navigateur ou dans l'application installée
// (le stockage local n'est pas partagé entre eux). Fonctions pures, testées par guestCarryOverCore.test.mjs.
export interface CarryLine { productId: string; shopId: string; quantity: number; variants: Record<string, string>; variantId?: string; waistCm?: number }
export interface GuestCarryOver { cart: CarryLine[]; favorites: string[] }

export const MAX_CARRY_LINES = 15;
export const MAX_CARRY_FAVORITES = 30;
const ID = /^[0-9a-zA-Z_-]{1,64}$/;

function cleanLine(raw: unknown): CarryLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.productId !== 'string' || !ID.test(r.productId) || typeof r.shopId !== 'string' || !ID.test(r.shopId)) return null;
  const quantity = Math.round(Number(r.quantity));
  if (!Number.isFinite(quantity) || quantity < 1) return null;
  const variants: Record<string, string> = {};
  if (r.variants && typeof r.variants === 'object') {
    for (const [k, v] of Object.entries(r.variants as Record<string, unknown>).slice(0, 8)) {
      if (typeof v === 'string' && k.length <= 40 && v.length <= 60) variants[k] = v;
    }
  }
  const line: CarryLine = { productId: r.productId, shopId: r.shopId, quantity: Math.min(quantity, 99), variants };
  if (typeof r.variantId === 'string' && ID.test(r.variantId)) line.variantId = r.variantId;
  const waist = Number(r.waistCm);
  if (Number.isFinite(waist) && waist >= 30 && waist <= 250) line.waistCm = Math.round(waist * 10) / 10;
  return line;
}

/** Données à envoyer avec la création du compte (les plus récentes, bornées) ; null s'il n'y a rien à garder. */
export function packGuestState(cart: readonly unknown[], favorites: readonly unknown[]): GuestCarryOver | null {
  const lines = cart.map(cleanLine).filter((l): l is CarryLine => l !== null).slice(-MAX_CARRY_LINES);
  const favs = [...new Set(favorites.filter((f): f is string => typeof f === 'string' && ID.test(f)))].slice(-MAX_CARRY_FAVORITES);
  return lines.length === 0 && favs.length === 0 ? null : { cart: lines, favorites: favs };
}

/** Relecture prudente des données revenues du serveur (jamais de confiance aveugle). */
export function unpackGuestState(raw: unknown): GuestCarryOver | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  return packGuestState(Array.isArray(r.cart) ? r.cart : [], Array.isArray(r.favorites) ? r.favorites : []);
}

export function lineKey(l: { productId: string; variantId?: string; variants?: Record<string, string>; waistCm?: number }): string {
  const v = Object.entries(l.variants ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return `${l.productId}|${l.variantId ?? ''}|${JSON.stringify(v)}|${l.waistCm ?? ''}`;
}

/** Ajoute au panier actuel les lignes reçues qui n'y sont pas déjà (jamais de doublon, jamais d'écrasement). */
export function mergeCartLines<T extends { productId: string; variantId?: string; variants?: Record<string, string>; waistCm?: number }>(
  current: readonly T[], incoming: readonly T[],
): T[] {
  const seen = new Set(current.map(lineKey));
  const added = incoming.filter((l) => { const k = lineKey(l); if (seen.has(k)) return false; seen.add(k); return true; });
  return added.length === 0 ? [...current] : [...current, ...added];
}

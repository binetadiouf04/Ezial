// Collabs et jeux concours préparés par l'admin (docs/sql/colis-offerts-admin.sql). Code pur, testé par giftOrdersCore.test.mjs.
// Un colis offert : 0 F, aucun versement, aucun livreur ; la base revérifie tout.

export type GiftKind = 'collab' | 'contest';
export const GIFT_KINDS: { id: GiftKind; label: string }[] = [{ id: 'collab', label: 'Collab' }, { id: 'contest', label: 'Jeu concours' }];
export const GIFT_STEP_LABEL: Record<string, string> = {
  preparing: 'En préparation', collecting: 'En préparation', ready: 'Prêt', handed_over: 'Expédié', in_transit: 'En route', out_for_delivery: 'En route',
  available: 'Arrivé, à retirer', delivered: 'Livré', picked_up: 'Récupéré', cancelled: 'Annulé',
};
/** Étapes où le colis peut encore changer. */
const OPEN_STEPS = ['preparing', 'collecting', 'ready'];

export interface GiftPerson { firstName: string; lastName: string; phone: string; address: string; notes: string }
export interface GiftItem {
  id: string; name: string; photo: string; options: Record<string, string>; quantity: number; value: number; note: string;
  /** Article du site déjà chez l'admin : le stock n'a pas bougé. */ owned: boolean; offSite: boolean;
  /** Boutique ou fournisseur où aller le chercher ; vide = chez Ezial. */ place: string;
}
export interface GiftOrder extends GiftPerson { id: string; number: string; kind: GiftKind; createdAt: string; step: string; trackingKey: string; international: boolean; items: GiftItem[] }
export interface GiftVariant { id: string; options: Record<string, string>; stock: number }
export interface GiftProduct { id: string; name: string; reference: string; shop: string; price: number; stock: number; photos: { path: string; color: string }[]; variants: GiftVariant[] }
/** Article choisi, pas encore enregistré. `variantId` vide = article pas sur le site. */
export interface GiftDraft { key: string; variantId: string; name: string; photo: string; optionsText: string; quantity: number; note: string; owned: boolean; price: number }

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const isRow = (x: unknown): x is Record<string, unknown> => Boolean(x) && typeof x === 'object';
const rows = (raw: unknown): Record<string, unknown>[] => (Array.isArray(raw) ? raw : []).filter((x): x is Record<string, unknown> => isRow(x) && typeof x.id === 'string');
const options = (raw: unknown): Record<string, string> => (isRow(raw) && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, String(v ?? '').trim()]).filter(([, v]) => v)) : {});

export function parseGiftOrders(raw: unknown): GiftOrder[] {
  return rows(raw).map((o) => ({
    id: o.id as string, number: text(o.number), kind: o.kind === 'contest' ? 'contest' as const : 'collab' as const, createdAt: text(o.createdAt), step: text(o.step) || 'preparing',
    trackingKey: text(o.key), international: o.international === true,
    firstName: text(o.firstName), lastName: text(o.lastName), phone: text(o.phone), address: text(o.address), notes: text(o.notes),
    items: rows(o.items).map((i) => ({
      id: i.id as string, name: text(i.name), photo: text(i.photo), options: options(i.options), quantity: num(i.quantity), value: num(i.value), note: text(i.note),
      owned: i.owned === true, offSite: i.offSite === true, place: text(i.place),
    })),
  }));
}

export function parseGiftProducts(raw: unknown): GiftProduct[] {
  return rows(raw).map((p) => ({
    id: p.id as string, name: text(p.name), reference: text(p.reference), shop: text(p.shop), price: num(p.price), stock: num(p.stock),
    photos: (Array.isArray(p.photos) ? p.photos : []).filter(isRow).map((i) => ({ path: text(i.path), color: text(i.color) })).filter((i) => i.path),
    variants: rows(p.variants).map((v) => ({ id: v.id as string, options: options(v.options), stock: num(v.stock) })),
  })).filter((p) => p.variants.length > 0);
}

/** « Rouille, L » ; « Taille standard » n'apprend rien : pas affiché. */
export const optionsText = (o: Record<string, string>): string => Object.values(o).filter((v) => v.toLowerCase() !== 'taille standard').join(', ');
export const personName = (p: Pick<GiftPerson, 'firstName' | 'lastName'>): string => `${p.firstName} ${p.lastName}`.trim();
export const giftValue = (items: readonly { value: number }[]): number => items.reduce((s, i) => s + i.value, 0);
export const giftCanChange = (o: Pick<GiftOrder, 'step'>): boolean => OPEN_STEPS.includes(o.step);

/** Photo de la couleur (ou senteur) choisie, sinon la première. */
export function giftPhoto(p: GiftProduct, v: GiftVariant | undefined): string {
  const values = Object.values(v?.options ?? {});
  return (p.photos.find((i) => i.color && values.includes(i.color)) ?? p.photos[0])?.path ?? '';
}

/** Les colles se vendent par 2, mais on n'en offre qu'une (sa règle du 1er janv. 2027). */
export const suggestedNote = (name: string): string => (/colle/i.test(name) && /lot de 2/i.test(name) ? '1 SEULE, pas les 2 du lot' : '');

export const giftPayload = (items: readonly GiftDraft[]) => items.map((i) => (i.variantId
  ? { variantId: i.variantId, quantity: String(i.quantity), note: i.note.trim(), owned: i.owned }
  : { name: i.name.trim(), quantity: String(i.quantity), note: i.note.trim(), photo: i.photo }));

export function giftError(person: GiftPerson, items: readonly GiftDraft[] | null): string | null {
  if (!person.firstName.trim()) return 'Écrivez au moins le prénom.';
  if (person.phone.trim() && person.phone.replace(/\D/g, '').length < 8) return 'Numéro de téléphone invalide.';
  if (items && items.length === 0) return 'Ajoutez au moins un article.';
  return null;
}

/** Où aller chercher quoi, pour tous les colis encore en préparation. Mêmes articles réunis. */
export function giftPickups(orders: readonly GiftOrder[]): { place: string; lines: string[] }[] {
  const places = new Map<string, Map<string, number>>();
  for (const o of orders) {
    if (o.step !== 'preparing' && o.step !== 'collecting') continue;
    for (const i of o.items) {
      if (!i.place) continue;
      const opt = optionsText(i.options);
      const label = opt ? `${i.name} (${opt})` : i.name;
      const lines = places.get(i.place) ?? new Map<string, number>();
      lines.set(label, (lines.get(label) ?? 0) + i.quantity);
      places.set(i.place, lines);
    }
  }
  return [...places].sort(([a], [b]) => a.localeCompare(b, 'fr')).map(([place, lines]) => ({ place, lines: [...lines].map(([l, q]) => `${q} × ${l}`) }));
}

export const giftTrackingMessage = (firstName: string, link: string): string => `Bonjour ${firstName}, ton colis Ezial se prépare. Tu peux le suivre ici :\n${link}`;

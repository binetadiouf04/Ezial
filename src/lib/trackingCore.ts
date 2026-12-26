// Suivi d'audience et de commerce (Google Analytics 4 + pixel Meta) : logique PURE, testée par trackingCore.test.mjs.
// Aucun nom, téléphone, e-mail ni adresse n'est jamais envoyé : seulement des produits, des montants (FCFA, devise XOF) et des quantités.

export const CURRENCY = 'XOF';

export interface TrackItem { id: string; name: string; price: number; quantity?: number; category?: string; subcategory?: string; shop?: string; variant?: string }

export type CommerceEvent =
  | { type: 'view_item'; item: TrackItem }
  | { type: 'view_item_list'; listId: string; listName: string; items: TrackItem[] }
  | { type: 'select_item'; listId: string; listName: string; item: TrackItem; index: number }
  | { type: 'search'; term: string; resultCount: number }
  | { type: 'add_to_cart'; item: TrackItem }
  | { type: 'remove_from_cart'; item: TrackItem }
  | { type: 'view_cart'; items: TrackItem[] }
  | { type: 'add_to_wishlist'; item: TrackItem }
  | { type: 'begin_checkout'; items: TrackItem[]; coupon?: string }
  | { type: 'add_shipping_info'; items: TrackItem[]; shippingTier: string }
  | { type: 'add_payment_info'; items: TrackItem[]; paymentType: string }
  | { type: 'purchase'; transactionId: string; items: TrackItem[]; shipping: number; /** Montant réellement payé hors livraison (réductions déduites) ; sinon somme des articles. */ value?: number; coupon?: string }
  | { type: 'sign_up'; method: string }
  | { type: 'login'; method: string };

const money = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0);
const qty = (it: TrackItem): number => { const q = Number(it.quantity ?? 1); return Number.isFinite(q) && q > 0 ? q : 1; };
export const itemsValue = (items: readonly TrackItem[]): number => money(items.reduce((s, it) => s + money(it.price) * qty(it), 0));
const clip = (s: string | undefined, n = 100): string | undefined => (s ? s.slice(0, n) : undefined);

export function ga4Item(it: TrackItem, index?: number): Record<string, unknown> {
  const out: Record<string, unknown> = { item_id: it.id, item_name: clip(it.name), price: money(it.price), quantity: qty(it) };
  if (it.category) out.item_category = it.category;
  if (it.subcategory) out.item_category2 = it.subcategory;
  if (it.shop) out.item_brand = clip(it.shop);
  if (it.variant) out.item_variant = clip(it.variant);
  if (index !== undefined) out.index = index;
  return out;
}

export interface Dispatch { name: string; params: Record<string, unknown> }
export interface MetaDispatch { kind: 'track' | 'trackCustom'; name: string; params: Record<string, unknown>; eventId?: string }

const metaCommerce = (items: readonly TrackItem[]) => ({
  content_type: 'product', content_ids: items.map((i) => i.id),
  contents: items.map((i) => ({ id: i.id, quantity: qty(i), item_price: money(i.price) })),
  num_items: Math.round(items.reduce((s, i) => s + qty(i), 0)), value: itemsValue(items), currency: CURRENCY,
});

/** Événement GA4 correspondant (noms officiels GA4, devise XOF). */
export function toGa4(e: CommerceEvent): Dispatch {
  switch (e.type) {
    case 'view_item': return { name: 'view_item', params: { currency: CURRENCY, value: itemsValue([e.item]), items: [ga4Item(e.item)] } };
    case 'view_item_list': return { name: 'view_item_list', params: { item_list_id: e.listId, item_list_name: e.listName, items: e.items.slice(0, 40).map((it, i) => ga4Item(it, i)) } };
    case 'select_item': return { name: 'select_item', params: { item_list_id: e.listId, item_list_name: e.listName, items: [ga4Item(e.item, e.index)] } };
    case 'search': return { name: 'search', params: { search_term: clip(e.term, 100), results_count: e.resultCount } };
    case 'add_to_cart': return { name: 'add_to_cart', params: { currency: CURRENCY, value: itemsValue([e.item]), items: [ga4Item(e.item)] } };
    case 'remove_from_cart': return { name: 'remove_from_cart', params: { currency: CURRENCY, value: itemsValue([e.item]), items: [ga4Item(e.item)] } };
    case 'view_cart': return { name: 'view_cart', params: { currency: CURRENCY, value: itemsValue(e.items), items: e.items.map((it) => ga4Item(it)) } };
    case 'add_to_wishlist': return { name: 'add_to_wishlist', params: { currency: CURRENCY, value: itemsValue([e.item]), items: [ga4Item(e.item)] } };
    case 'begin_checkout': return { name: 'begin_checkout', params: { currency: CURRENCY, value: itemsValue(e.items), ...(e.coupon ? { coupon: e.coupon } : {}), items: e.items.map((it) => ga4Item(it)) } };
    case 'add_shipping_info': return { name: 'add_shipping_info', params: { currency: CURRENCY, value: itemsValue(e.items), shipping_tier: e.shippingTier, items: e.items.map((it) => ga4Item(it)) } };
    case 'add_payment_info': return { name: 'add_payment_info', params: { currency: CURRENCY, value: itemsValue(e.items), payment_type: e.paymentType, items: e.items.map((it) => ga4Item(it)) } };
    case 'purchase': return { name: 'purchase', params: { transaction_id: e.transactionId, currency: CURRENCY, value: e.value !== undefined ? money(e.value) : itemsValue(e.items), shipping: money(e.shipping), ...(e.coupon ? { coupon: e.coupon } : {}), items: e.items.map((it) => ga4Item(it)) } };
    case 'sign_up': return { name: 'sign_up', params: { method: e.method } };
    case 'login': return { name: 'login', params: { method: e.method } };
  }
}

/** Événement Meta équivalent (standard quand il existe, sinon personnalisé). */
export function toMeta(e: CommerceEvent): MetaDispatch {
  switch (e.type) {
    case 'view_item': return { kind: 'track', name: 'ViewContent', params: { ...metaCommerce([e.item]), content_name: clip(e.item.name) } };
    case 'view_item_list': return { kind: 'trackCustom', name: 'ViewItemList', params: { content_name: clip(e.listName), content_ids: e.items.slice(0, 40).map((i) => i.id), content_type: 'product' } };
    case 'select_item': return { kind: 'trackCustom', name: 'SelectItem', params: { content_name: clip(e.item.name), content_ids: [e.item.id], content_type: 'product', list_name: clip(e.listName) } };
    case 'search': return { kind: 'track', name: 'Search', params: { search_string: clip(e.term, 100), content_type: 'product' } };
    case 'add_to_cart': return { kind: 'track', name: 'AddToCart', params: { ...metaCommerce([e.item]), content_name: clip(e.item.name) } };
    case 'remove_from_cart': return { kind: 'trackCustom', name: 'RemoveFromCart', params: metaCommerce([e.item]) };
    case 'view_cart': return { kind: 'trackCustom', name: 'ViewCart', params: metaCommerce(e.items) };
    case 'add_to_wishlist': return { kind: 'track', name: 'AddToWishlist', params: { ...metaCommerce([e.item]), content_name: clip(e.item.name) } };
    case 'begin_checkout': return { kind: 'track', name: 'InitiateCheckout', params: metaCommerce(e.items) };
    case 'add_shipping_info': return { kind: 'trackCustom', name: 'AddShippingInfo', params: { ...metaCommerce(e.items), shipping_tier: e.shippingTier } };
    case 'add_payment_info': return { kind: 'track', name: 'AddPaymentInfo', params: { ...metaCommerce(e.items), payment_type: e.paymentType } };
    case 'purchase': return { kind: 'track', name: 'Purchase', params: { ...metaCommerce(e.items), ...(e.value !== undefined ? { value: money(e.value) } : {}) }, eventId: `purchase-${e.transactionId}` };
    case 'sign_up': return { kind: 'track', name: 'CompleteRegistration', params: { status: true, registration_method: e.method } };
    case 'login': return { kind: 'trackCustom', name: 'Login', params: { method: e.method } };
  }
}

/** Achat à compter : payé, pas annulé, et commande récente (rouvrir une ancienne commande ne recompte jamais une vente). */
export function isTrackablePurchase(o: { paymentStatus?: string; orderStatus?: string; date: string }, now: number): boolean {
  const age = now - Date.parse(o.date);
  return o.paymentStatus === 'paid' && o.orderStatus !== 'cancelled' && age > -10 * 60_000 && age < 3 * 60 * 60_000;
}

// ---------------------------------------------------------------- adresses de page

/** Espace privé (vendeur) : jamais suivi. */
export function isPrivateArea(path: string): boolean {
  const p = path.split('?')[0].split('#')[0];
  return p === '/pro' || p.startsWith('/pro/');
}

const SENSITIVE_PREFIXES = ['/commande/', '/suivi/', '/compte', '/profil', '/commandes', '/checkout', '/abonnement/retour', '/paiement', '/reinitialiser', '/confirmation'];
/** Pages liées à une commande ou à un compte : pas de page vue Meta (qui lit l'adresse réelle). */
export function isSensitivePath(path: string): boolean {
  const p = path.split('?')[0].split('#')[0];
  return isPrivateArea(p) || SENSITIVE_PREFIXES.some((s) => p === s.replace(/\/$/, '') || p.startsWith(s.endsWith('/') ? s : `${s}/`) || (!s.endsWith('/') && p.startsWith(s)));
}

const KEEP_QUERY = new Set(['q']);
/** Adresse envoyée à Google : numéros de commande et jetons remplacés, paramètres inutiles retirés (seule la recherche « q » reste). */
export function sanitizePath(pathAndSearch: string): string {
  const [rawPath, rawQuery = ''] = pathAndSearch.split('#')[0].split('?');
  let path = rawPath.replace(/\/+$/, '') || '/';
  path = path
    .replace(/^\/compte\/commande\/[^/]+/, '/compte/commande/:id')
    .replace(/^\/commande\/[^/]+/, '/commande/:id')
    .replace(/^\/suivi\/[^/]+/, '/suivi/:id');
  const keep = [...new URLSearchParams(rawQuery).entries()].filter(([k]) => KEEP_QUERY.has(k) && !isSensitivePath(path));
  const query = keep.length ? `?${new URLSearchParams(keep.map(([k, v]) => [k, v.slice(0, 100)])).toString()}` : '';
  return path + query;
}

// ---------------------------------------------------------------- consentement

export const CONSENT_KEY = 'ezial-consent-v1';
export interface ConsentState { v: 1; analytics: boolean; marketing: boolean; at: string }

export function parseConsent(raw: string | null): ConsentState | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as Record<string, unknown>;
    if (x && x.v === 1 && typeof x.analytics === 'boolean' && typeof x.marketing === 'boolean' && typeof x.at === 'string') return { v: 1, analytics: x.analytics, marketing: x.marketing, at: x.at };
  } catch { /* contenu illisible : comme s'il n'y avait pas de choix */ }
  return null;
}

/** Signaux Google Consent Mode v2 pour un choix donné (refus par défaut tant qu'aucun choix n'est fait). */
export function consentSignals(c: ConsentState | null): Record<string, 'granted' | 'denied'> {
  const a = c?.analytics === true ? 'granted' : 'denied';
  const m = c?.marketing === true ? 'granted' : 'denied';
  return { analytics_storage: a, ad_storage: m, ad_user_data: m, ad_personalization: m };
}

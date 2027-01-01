// Commande sans compte (demande de la propriétaire, 28 déc. 2026) : fonctions pures, testées par guestCheckoutCore.test.mjs.

const SITE = 'https://www.ezial.net';
const KEY = /^[0-9a-f]{64}$/;

/** Réglage Supabase « Allow anonymous sign-ins », lu dans /auth/v1/settings (public). */
export function anonymousSignInsAllowed(settings: unknown): boolean {
  const ext = (settings as { external?: { anonymous_users?: unknown } } | null)?.external;
  return ext?.anonymous_users === true;
}

/** « 77 123 45 67 », « +221771234567 » : au moins 8 chiffres après l'indicatif, comme le contrôle du serveur. */
export function isUsablePhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, '');
  const local = digits.startsWith('00') ? digits.slice(2) : digits;
  return local.length >= 8 && local.length <= 15 && !(local.startsWith('221') && local.length < 12);
}

/** Numéro tapé à la main (« ezi 261227 000089 ») remis au format des commandes ; null s'il ne peut pas en être un. */
export function normalizeOrderNumber(raw: string): string | null {
  const m = /^(?:EZI)?\D*(\d{6})\D*(\d{4,8})$/.exec(raw.trim().toUpperCase());
  return m ? `EZI-${m[1]}-${m[2]}` : null;
}

export function readTrackingKey(route: string): string | null {
  const key = new URLSearchParams(route.split('?')[1] ?? '').get('cle') ?? '';
  return KEY.test(key) ? key : null;
}

export function trackingLink(orderNumber: string, key: string): string {
  return `${SITE}/suivi/${encodeURIComponent(orderNumber)}?cle=${key}`;
}

export interface TrackedOrder {
  full: boolean;
  orderNumber: string;
  createdAt: string;
  status: string;
  paymentStatus: string;
  paymentRequired: boolean;
  /** Fin du délai de paiement (lien privé seulement). */
  paymentDeadline: string | null;
  missionStatus: string | null;
  neighborhood: string | null;
  deliveryDate: string | null;
  deliverySlot: string | null;
  subtotal: number; discount: number; deliveryFee: number; deliveryDiscount: number; urgentFee: number; total: number;
  deliveryCode: string | null;
  international: {
    status: string; city: string | null; country: string | null; minDays: number; maxDays: number; incident: string | null;
    dates: Record<string, string>; arrival: { address: string; phone: string | null; note: string | null } | null;
  } | null;
  /** Colis offert (COLLAB01) : les prix ne sont pas montrés. */
  offered: boolean;
  shops: { name: string; type: 'delivery' | 'pickup'; status: string; address: string | null; pickupCode: string | null }[];
  items: { productId: string; name: string; options: Record<string, string>; quantity: number; total: number }[];
}

export type TrackResult = { order: TrackedOrder } | 'not_found' | 'limited' | 'error';

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const readDates = (raw: unknown): Record<string, string> => (raw && typeof raw === 'object'
  ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string' && !Number.isNaN(Date.parse(e[1])))) : {});
function readArrival(raw: unknown): { address: string; phone: string | null; note: string | null } | null {
  const a = raw as Record<string, unknown> | null;
  const address = a && typeof a === 'object' ? text(a.address) : null;
  return a && address ? { address, phone: text(a.phone), note: text(a.note) } : null;
}

/** Réponse de track_order() relue prudemment. */
export function readTrackResult(raw: unknown): TrackResult {
  if (!raw || typeof raw !== 'object') return 'error';
  const r = raw as Record<string, unknown>;
  if (r.found !== true) return r.limited === true ? 'limited' : 'not_found';
  const intl = r.international as Record<string, unknown> | null;
  return {
    order: {
      full: r.full === true,
      orderNumber: text(r.orderNumber) ?? '', createdAt: text(r.createdAt) ?? '', status: text(r.status) ?? '',
      paymentStatus: text(r.paymentStatus) ?? '', paymentRequired: r.paymentRequired === true, paymentDeadline: text(r.paymentDeadline), missionStatus: text(r.missionStatus),
      neighborhood: text(r.neighborhood), deliveryDate: text(r.deliveryDate), deliverySlot: text(r.deliverySlot),
      subtotal: num(r.subtotal), discount: num(r.discount), deliveryFee: num(r.deliveryFee), deliveryDiscount: num(r.deliveryDiscount),
      urgentFee: num(r.urgentFee), total: num(r.total), deliveryCode: text(r.deliveryCode),
      international: intl ? {
        status: text(intl.status) ?? '', city: text(intl.city), country: text(intl.country), minDays: num(intl.minDays), maxDays: num(intl.maxDays), incident: text(intl.incident),
        dates: readDates(intl.dates), arrival: readArrival(intl.arrival),
      } : null,
      offered: r.offered === true,
      shops: (Array.isArray(r.shops) ? r.shops : []).map((s: Record<string, unknown>) => ({
        name: text(s.name) ?? 'Boutique', type: s.type === 'pickup' ? 'pickup' as const : 'delivery' as const, status: text(s.status) ?? '',
        address: text(s.address), pickupCode: text(s.pickupCode),
      })),
      items: (Array.isArray(r.items) ? r.items : []).map((i: Record<string, unknown>) => ({
        productId: text(i.productId) ?? '', name: text(i.name) ?? 'Article', quantity: num(i.quantity) || 1, total: num(i.total),
        options: i.options && typeof i.options === 'object' ? i.options as Record<string, string> : {},
      })),
    },
  };
}

/** Pourquoi créer un compte, en une phrase (commande, « Mon compte », formulaire). Les codes promo sont réservés aux comptes. */
export const GUEST_ACCOUNT_BENEFIT = 'Codes promo, et vos commandes et favoris sur tous vos appareils.';

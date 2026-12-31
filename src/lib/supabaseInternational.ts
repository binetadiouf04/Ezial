import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';
import { emailDispatchOutcome } from './intlEmailCore';
import { parsePublicInternationalInfo, type IntlAttributeRule, type IntlSeoEntry } from '@/shared/internationalSeo';

// Ezial International — « Retrait GP » (expédition groupée, retrait dans un point partenaire d'une ville desservie).
// Toutes les règles (ouverture, éligibilité par pays, poids estimés, prix au poids, taux de change, carte obligatoire,
// statuts, budget, marges) sont appliquées par la base (docs/sql/international-1-retrait-gp.sql puis
// international-2-tarification-poids.sql). Ce fichier n'appelle que les fonctions prévues pour le navigateur ;
// le client ne reçoit jamais de coût interne, de tarif partenaire ni de marge.

export { XOF_PER_EUR, xofToEur, formatEur, formatMoney, formatDays, normalizeCity, matchServedCity, pickupDirectionsUrl, telUrl, whatsappUrl } from './internationalCore';

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

function friendly(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code === 'P0001' && error.message) return error.message;
  return fallback;
}

// ─── Client ────────────────────────────────────────────────────────────────

export interface PickupPoint {
  id: string;
  name: string;
  address: string | null;
  postalCode: string | null;
  phone: string | null;
  hours: string | null;
  instructions: string | null;
  /** WhatsApp du point (format international), coordonnées GPS et lien Google Maps (international-6-points-retrait.sql). */
  whatsapp: string | null;
  latitude: number | null;
  longitude: number | null;
  mapsUrl: string | null;
}
/** Ville desservie : prix « à partir de » (1 kg facturable minimum), en FCFA et dans la devise de la destination.
 * pickupOnArrival : l'adresse et le numéro de récupération sont communiqués à l'arrivée du colis (pas de point à choisir,
 * international-9-retrait-annonce.sql). */
export interface IntlCity { id: string; name: string; fromXof: number; fromDisplay: number; minDays: number | null; maxDays: number | null; pickupOnArrival: boolean; pickupPoints: PickupPoint[] }
export interface IntlCountry { code: string; name: string; currency: string; minDays: number | null; maxDays: number | null; cities: IntlCity[] }

/** Point sans son identifiant (détail de commande, où il n'est pas transmis). */
function withoutId(p: PickupPoint): Omit<PickupPoint, 'id'> {
  const rest: Partial<PickupPoint> = { ...p };
  delete rest.id;
  return rest as Omit<PickupPoint, 'id'>;
}

function parsePoint(p: Record<string, unknown>): PickupPoint {
  return {
    id: String(p.id), name: String(p.name), address: strOrNull(p.address), postalCode: strOrNull(p.postalCode), phone: strOrNull(p.phone),
    hours: strOrNull(p.hours), instructions: strOrNull(p.instructions),
    whatsapp: strOrNull(p.whatsapp), latitude: numOrNull(p.latitude), longitude: numOrNull(p.longitude), mapsUrl: strOrNull(p.mapsUrl),
  };
}

export function parseCountries(raw: unknown): IntlCountry[] {
  return arr(raw).map((c) => ({
    code: String(c.code), name: String(c.name), currency: String(c.currency ?? 'EUR'),
    minDays: numOrNull(c.minDays), maxDays: numOrNull(c.maxDays),
    cities: arr(c.cities).map((ci) => ({
      id: String(ci.id), name: String(ci.name), fromXof: num(ci.fromXof), fromDisplay: num(ci.fromDisplay),
      minDays: numOrNull(ci.minDays), maxDays: numOrNull(ci.maxDays),
      pickupOnArrival: ci.pickupOnArrival === true,
      pickupPoints: arr(ci.pickupPoints).map(parsePoint),
    })),
  }));
}

/** Offre « Retrait GP » pour le client connecté ; null si elle n'est pas proposée (jamais en cas de doute). */
export async function fetchInternationalOffer(): Promise<IntlCountry[] | null> {
  try {
    const { data, error } = await supabase.rpc('international_offer');
    if (error || !data || (data as { available?: unknown }).available !== true) return null;
    const countries = parseCountries((data as { countries?: unknown }).countries).filter((c) => c.cities.length > 0);
    return countries.length > 0 ? countries : null;
  } catch {
    return null;
  }
}

export interface PublicInternationalInfo {
  enabled: boolean;
  countries: IntlCountry[];
  categories: { country: string; category: string; subcategory: string; eligible: boolean; note: string | null }[];
  /** Textes SEO saisis dans l'Admin, pour la page principale ('main') et les pays proposés (international-5-seo.sql). */
  seo: Record<string, IntlSeoEntry>;
  /** Règles par caractéristique (international-7-exclusions-france.sql). */
  attributeRules: IntlAttributeRule[];
}

const DISABLED_INFO: PublicInternationalInfo = { enabled: false, countries: [], categories: [], seo: {}, attributeRules: [] };

/** Contenu public des pages Livraison internationale (vide tant que l'offre n'est pas activée pour tous). */
export async function fetchPublicInternationalInfo(): Promise<PublicInternationalInfo> {
  try {
    const { data, error } = await supabase.rpc('international_public_info');
    const v = (data ?? {}) as Record<string, unknown>;
    if (error || v.enabled !== true) return DISABLED_INFO;
    return {
      enabled: true,
      seo: parsePublicInternationalInfo(v).seo,
      attributeRules: parsePublicInternationalInfo(v).attributeRules,
      countries: parseCountries(v.countries),
      categories: arr(v.categories).map((r) => ({
        country: String(r.country ?? '*'), category: String(r.category), subcategory: String(r.subcategory ?? ''), eligible: r.eligible === true, note: strOrNull(r.note),
      })),
    };
  } catch {
    return DISABLED_INFO;
  }
}

/** Articles du panier non expédiables vers ce pays (règles de la base), dès le choix du pays ; [] en cas d'erreur. */
export async function fetchCountryIneligibleIds(countryCode: string, productIds: string[]): Promise<string[]> {
  if (!countryCode || productIds.length === 0) return [];
  try {
    const { data, error } = await supabase.rpc('international_country_check', { p_country: countryCode, p_product_ids: productIds });
    if (error || !Array.isArray(data)) return [];
    return (data as unknown[]).map(String);
  } catch {
    return [];
  }
}

/** Produits actuellement expédiables (vers un pays proposé, ou ce pays) : identifiants, les plus récents d'abord. */
export async function fetchInternationalProductIds(countryCode: string | null, limit = 12): Promise<string[]> {
  try {
    const { data, error } = await supabase.rpc('international_public_products', { p_country: countryCode, p_limit: limit });
    if (error || !Array.isArray(data)) return [];
    return (data as unknown[]).map(String);
  } catch {
    return [];
  }
}

/** Codes des pays proposés vers lesquels ce produit est expédiable (vide si l'offre est désactivée). */
export async function fetchProductInternationalCountries(productId: string): Promise<string[]> {
  try {
    const { data, error } = await supabase.rpc('international_public_product_countries', { p_product_id: productId });
    if (error || !Array.isArray(data)) return [];
    return (data as unknown[]).map(String);
  } catch {
    return [];
  }
}

export interface CartLine { productId: string; variantId: string | null; quantity: number }

export interface InternationalQuote {
  weightG: number;
  billableKg: number;
  priceXof: number;
  priceDisplay: number;
  /** Dont collecte à Dakar (prix d'une livraison normale jusqu'au siège) ; 0 si la base ne la renvoie pas. */
  collectXof: number;
  /** Siège Ezial, quand il y a des articles à aller chercher : destination du devis de collecte exact. */
  collectTo: { lat: number; lng: number } | null;
  /** Devis de collecte retenu par la base (à renvoyer avec la commande). */
  collectQuoteId?: string;
  shopCount: number;
  currency: string;
  minDays: number | null;
  maxDays: number | null;
  /** Articles non expédiables vers ce pays : signalés, jamais retirés automatiquement du panier. */
  ineligibleProductIds: string[];
}

/** Prix d'expédition du panier vers une ville (poids estimé côté serveur) ; null si indisponible. */
export async function fetchInternationalQuote(cityId: string, items: CartLine[], collectQuoteId?: string): Promise<InternationalQuote | null> {
  try {
    const { data, error } = await supabase.rpc('international_quote', {
      p_city_id: cityId,
      p_items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity })),
      ...(collectQuoteId ? { p_collect_quote: collectQuoteId } : {}),
    });
    const v = (data ?? {}) as Record<string, unknown>;
    if (error || v.available !== true) return null;
    const hq = (v.hq ?? {}) as Record<string, unknown>;
    return {
      weightG: num(v.weightG), billableKg: num(v.billableKg), priceXof: num(v.priceXof), priceDisplay: num(v.priceDisplay),
      collectXof: num(v.collectXof), shopCount: num(v.shopCount),
      collectTo: v.collectCourse === true && num(hq.lat) && num(hq.lng) ? { lat: num(hq.lat), lng: num(hq.lng) } : null,
      ...(collectQuoteId && v.collectExact === true ? { collectQuoteId } : {}),
      currency: String(v.currency ?? 'EUR'), minDays: numOrNull(v.minDays), maxDays: numOrNull(v.maxDays),
      ineligibleProductIds: (Array.isArray(v.ineligibleProductIds) ? v.ineligibleProductIds : []).map(String),
    };
  } catch {
    return null;
  }
}

/** Éligibilité générale (tous pays) de chaque produit du panier (productId → expédiable). */
export async function checkInternationalCart(productIds: string[]): Promise<Record<string, boolean>> {
  const ids = [...new Set(productIds)].slice(0, 200);
  if (ids.length === 0) return {};
  try {
    const { data, error } = await supabase.rpc('international_cart_check', { p_product_ids: ids });
    return error || !data ? {} : (data as Record<string, boolean>);
  } catch {
    return {};
  }
}

export interface InternationalOrderInput {
  /** Ville desservie ; pour un envoi par la Poste, la ville de départ (ex. Paris). */
  cityId: string;
  /** Point de retrait ; absent pour un envoi par la Poste. */
  pickupPointId?: string;
  recipientName: string;
  recipientPhone: string;
  buyerResidence?: { country?: string; city?: string; address?: string; postalCode?: string };
  /** « Autre ville » : le GP livre jusqu'à la ville de départ, puis la personne qui remet le colis l'envoie par la Poste
   * (international-8-envoi-poste.sql ; depuis international-9, seule la ville est demandée). */
  postForwarding?: boolean;
  postAddress?: PostAddress;
  /** Devis de la collecte jusqu'au siège : la base facture exactement ce prix. */
  collectQuoteId?: string;
}

// ─── Envoi par la Poste depuis la ville de départ (international-8-envoi-poste.sql) ────────────

/** Adresse postale de la cliente (numéro et rue, code postal, ville). */
export interface PostAddress { address: string; postalCode: string; city: string }

/** Tranche de la grille Colissimo enregistrée : prix (devise du pays) jusqu'à maxG grammes. */
export interface PostRate { maxG: number; price: number }

/** Pays où l'envoi par la Poste est proposé : ville de départ et grille indicative (frais payés à part). */
export interface PostForwardingInfo { countryCode: string; cityId: string; cityName: string; currency: string; rates: PostRate[]; note: string | null }

/** Adresse postale enregistrée sur une expédition (cliente propriétaire ou équipe). */
export interface PostForwardingDetails extends PostAddress { estimate: number | null; currency: string; fromCity: string | null }

export function parsePostForwardingInfo(raw: unknown): PostForwardingInfo[] {
  return arr(raw)
    .map((r) => ({
      countryCode: String(r.countryCode ?? ''), cityId: String(r.cityId ?? ''), cityName: String(r.cityName ?? ''),
      currency: String(r.currency ?? 'EUR'), note: strOrNull(r.note),
      rates: arr(r.rates).map((x) => ({ maxG: num(x.maxG), price: num(x.price) })).filter((x) => x.maxG > 0 && x.price > 0).sort((a, b) => a.maxG - b.maxG),
    }))
    .filter((r) => r.countryCode && r.cityId && r.rates.length > 0);
}

/** Pays proposant l'envoi par la Poste ; [] si rien n'est proposé ou en cas d'erreur (l'option est alors masquée). */
export async function fetchPostForwardingInfo(): Promise<PostForwardingInfo[]> {
  try {
    const { data, error } = await supabase.rpc('intl_post_forwarding_info');
    return error ? [] : parsePostForwardingInfo(data);
  } catch {
    return [];
  }
}

/** Estimation des frais de la Poste : première tranche dont maxG ≥ poids ; null sans poids ou hors grille. */
export function postEstimate(rates: PostRate[], weightG: number | null | undefined): number | null {
  if (!weightG || !Number.isFinite(weightG) || weightG <= 0) return null;
  const hit = [...rates].sort((a, b) => a.maxG - b.maxG).find((r) => r.maxG >= weightG);
  return hit ? hit.price : null;
}

function parsePostDetails(v: Record<string, unknown>): PostForwardingDetails {
  return {
    address: String(v.address ?? ''), postalCode: String(v.postalCode ?? ''), city: String(v.city ?? ''),
    estimate: numOrNull(v.estimate), currency: String(v.currency ?? 'EUR'), fromCity: strOrNull(v.fromCity),
  };
}

/** Adresse postale d'une commande ; null si la commande est un retrait au point, inaccessible ou en cas d'erreur. */
export async function fetchPostForwardingDetails(orderId: string): Promise<PostForwardingDetails | null> {
  return (await fetchIntlForwardingDetails(orderId))?.post ?? null;
}

// ─── Retrait communiqué à l'arrivée (international-9-retrait-annonce.sql) ──────────────────────

/** Adresse et numéro de récupération saisis par l'équipe à l'arrivée du colis. */
export interface IntlArrival { address: string; phone: string | null; note: string | null; at: string | null }

/** Détails d'une expédition pour la cliente propriétaire ou l'équipe : envoi par la Poste, retrait annoncé, arrivée. */
export interface IntlForwardingDetails {
  /** Envoi par la Poste depuis la ville de départ (« Autre ville ») ; null pour un retrait sur place. */
  post: PostForwardingDetails | null;
  /** Ville où l'adresse de récupération est communiquée à l'arrivée (pas de point de retrait choisi). */
  pickupOnArrival: boolean;
  /** Adresse et numéro de récupération, une fois le colis arrivé ; null avant. */
  arrival: IntlArrival | null;
}

export function parseIntlForwardingDetails(raw: unknown): IntlForwardingDetails | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const v = raw as Record<string, unknown>;
  const a = v.arrival && typeof v.arrival === 'object' ? (v.arrival as Record<string, unknown>) : null;
  const address = a ? strOrNull(typeof a.address === 'string' ? a.address.trim() : null) : null;
  return {
    post: v.postForwarding === true ? parsePostDetails(v) : null,
    pickupOnArrival: v.pickupOnArrival === true,
    arrival: a && address ? { address, phone: strOrNull(a.phone), note: strOrNull(a.note), at: strOrNull(a.at) } : null,
  };
}

/** intl_post_forwarding_details : null si la commande est inaccessible, sans expédition ou en cas d'erreur. */
export async function fetchIntlForwardingDetails(orderId: string): Promise<IntlForwardingDetails | null> {
  try {
    const { data, error } = await supabase.rpc('intl_post_forwarding_details', { p_order_id: orderId });
    return error ? null : parseIntlForwardingDetails(data);
  } catch {
    return null;
  }
}

/** Mêmes règles que admin_intl_set_arrival ; '' si la saisie est valide. */
export function arrivalInputError(address: string, phone: string, note: string): string {
  const a = address.trim();
  if (a.length < 5 || a.length > 300) return 'Indiquez l’adresse de récupération (5 à 300 caractères).';
  if (!/^\+?[0-9][0-9 .-]{5,19}$/.test(phone.trim())) return 'Numéro de téléphone invalide (indicatif international conseillé, ex. +33 6 12 34 56 78).';
  if (note.trim().length > 500) return 'Informations trop longues (500 caractères au plus).';
  return '';
}

/** Arrivée : adresse et numéro de récupération pour des commandes d'une même ville (colis « disponible », notification et e-mail). */
export async function adminIntlSetArrival(orderIds: string[], address: string, phone: string, note: string): Promise<{ updated: number; emails: number; withoutEmail: string[] } | { error: string }> {
  try {
    const { data, error } = await supabase.rpc('admin_intl_set_arrival', {
      p_order_ids: orderIds, p_address: address.trim(), p_phone: phone.trim(), p_note: note.trim() || null,
    });
    if (error) return { error: friendly(error, 'Enregistrement de l’arrivée impossible.') };
    const v = (data ?? {}) as Record<string, unknown>;
    // withoutEmail (canada-retrait-courriel.sql) : numéros des commandes sans adresse e-mail valide (notification seule).
    const withoutEmail = Array.isArray(v.withoutEmail) ? (v.withoutEmail as unknown[]).filter((x): x is string => typeof x === 'string' && x !== '') : [];
    return { updated: num(v.updated), emails: num(v.emails), withoutEmail };
  } catch {
    return { error: 'Enregistrement de l’arrivée impossible. Vérifiez votre connexion et réessayez.' };
  }
}

/** Demande l'envoi des e-mails en file (fonction serveur email-dispatch). sent = false si l'envoi n'est pas configuré ou a échoué ;
 * reason nomme alors le réglage exact (RESEND_API_KEY : service de courriel, EMAIL_FROM : adresse d'expédition). */
export async function dispatchQueuedEmails(): Promise<{ sent: boolean; reason?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke('email-dispatch', { body: {} });
    if (error) return { sent: false, reason: 'Fonction d’envoi des e-mails injoignable (email-dispatch).' };
    return emailDispatchOutcome(data);
  } catch {
    return { sent: false, reason: 'Fonction d’envoi des e-mails injoignable (email-dispatch).' };
  }
}

/** Réglage par ville (administrateurs) : adresse de retrait communiquée à l'arrivée, sans point à choisir. */
export async function adminIntlSetPickupOnArrival(cityId: string, value: boolean): Promise<{ error?: string }> {
  try {
    const { error } = await supabase.rpc('admin_intl_set_pickup_on_arrival', { p_city_id: cityId, p_value: value });
    return error ? { error: friendly(error, 'Enregistrement impossible.') } : {};
  } catch {
    return { error: 'Enregistrement impossible. Vérifiez votre connexion et réessayez.' };
  }
}

/** Villes à retrait annoncé (cityId → true/false), lues sous RLS (lecture réservée aux administrateurs) ; null en cas d'erreur. */
export async function fetchAdminPickupOnArrival(): Promise<Record<string, boolean> | null> {
  try {
    const { data, error } = await supabase.from('intl_cities').select('id, pickup_on_arrival');
    if (error || !Array.isArray(data)) return null;
    return Object.fromEntries((data as { id: string; pickup_on_arrival: boolean | null }[]).map((r) => [String(r.id), r.pickup_on_arrival === true]));
  } catch {
    return null;
  }
}

/** Admin › International › Commandes : adresses postales par commande (orderId → détails) ; {} en cas d'erreur. */
export async function fetchAdminPostForwardings(): Promise<Record<string, PostForwardingDetails>> {
  try {
    const { data, error } = await supabase.rpc('admin_intl_post_forwardings');
    if (error || !data || typeof data !== 'object') return {};
    return Object.fromEntries(Object.entries(data as Record<string, unknown>).map(([id, v]) => [id, parsePostDetails((v ?? {}) as Record<string, unknown>)]));
  } catch {
    return {};
  }
}

/** Crée une commande Retrait GP (create_order + prix d'expédition recalculé par la base) ; même réponse que createOrderInSupabase. */
export async function createInternationalOrder(payload: Record<string, unknown>, intl: InternationalOrderInput): Promise<{ result: Record<string, unknown> } | { error: string }> {
  const { data, error } = await supabase.rpc('create_international_order', { payload: { ...payload, ...intl } });
  if (error) {
    if (error.code === 'P0001' && error.message) return { error: error.message };
    return { error: 'La commande n’a pas pu être enregistrée. Vérifiez votre connexion et réessayez.' };
  }
  return { result: data as Record<string, unknown> };
}

export type ShipmentStatus = 'collecting' | 'handed_over' | 'in_transit' | 'available' | 'picked_up';
export type ShipmentIncident = 'delayed' | 'lost' | 'damaged' | 'unclaimed' | 'customs';

export interface MyShipment {
  status: ShipmentStatus;
  incident: ShipmentIncident | null;
  country: string;
  city: string;
  priceXof: number;
  priceDisplay: number;
  currency: string;
  minDays: number | null;
  maxDays: number | null;
  recipientName: string;
  recipientPhone: string;
  pickupPoint: Omit<PickupPoint, 'id'> | null;
  history: { status: ShipmentStatus | null; incident: string | null; at: string }[];
}

/** Suivi d'une commande Retrait GP du client connecté ; null pour une commande locale. */
export async function fetchMyShipment(orderId: string): Promise<MyShipment | null> {
  try {
    const { data, error } = await supabase.rpc('my_international_shipment', { p_order_id: orderId });
    if (error || !data) return null;
    const v = data as Record<string, unknown>;
    const pp = v.pickupPoint as Record<string, unknown> | null;
    return {
      status: v.status as ShipmentStatus, incident: (v.incident as ShipmentIncident | null) ?? null,
      country: String(v.country), city: String(v.city), priceXof: num(v.priceXof ?? v.feeXof), priceDisplay: num(v.priceDisplay ?? v.feeEur),
      currency: String(v.currency ?? 'EUR'), minDays: numOrNull(v.minDays), maxDays: numOrNull(v.maxDays),
      recipientName: String(v.recipientName ?? ''), recipientPhone: String(v.recipientPhone ?? ''),
      pickupPoint: pp ? withoutId(parsePoint({ ...pp, id: '' })) : null,
      history: arr(v.history).map((h) => ({ status: (h.status as ShipmentStatus | null) ?? null, incident: strOrNull(h.incident), at: String(h.at) })),
    };
  } catch {
    return null;
  }
}

/** Étapes affichées au client : simples, sans le détail interne (collecte, groupage, lots). */
export const CUSTOMER_STEPS: { key: ShipmentStatus; label: string }[] = [
  { key: 'collecting', label: 'En préparation' },
  { key: 'handed_over', label: 'Expédiée' },
  { key: 'in_transit', label: 'En route' },
  { key: 'available', label: 'Disponible au retrait' },
  { key: 'picked_up', label: 'Récupérée' },
];

export const INCIDENT_LABELS: Record<ShipmentIncident, string> = {
  delayed: 'Retard',
  lost: 'Colis perdu',
  damaged: 'Colis endommagé',
  unclaimed: 'Non récupéré',
  customs: 'Blocage douanier',
};

// ─── Ezial Admin ──────────────────────────────────────────────────────────

export const ADMIN_STATUS_LABELS: Record<ShipmentStatus, string> = {
  collecting: 'Payée / en collecte',
  handed_over: 'Remise au GP',
  in_transit: 'En transit',
  available: 'Disponible au point de retrait',
  picked_up: 'Récupérée par le client',
};

export const BATCH_STATUS_LABELS: Record<string, string> = {
  open: 'En préparation',
  handed_over: 'Remis au GP',
  in_transit: 'En transit',
  available: 'Arrivé au point de retrait',
  closed: 'Clôturé',
};

export type BillingBasis = 'cumulative' | 'per_parcel';
export type BillingRounding = 'exact' | 'ceil_kg';
export type BillingPricing = 'per_kg' | 'flat' | 'tiered';
export interface Tier { fromKg: number; ratePerKg: number }

export interface AdminPartner {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  billingBasis: BillingBasis;
  billingRounding: BillingRounding;
  billingMinKg: number;
  billingPricing: BillingPricing;
  flatAmount: number | null;
  tiers: Tier[];
  allowsMultiDestination: boolean;
  terms: string | null;
  active: boolean;
}

export interface AdminPoint extends PickupPoint { note: string | null; enabled: boolean }
export interface AdminCity {
  id: string;
  name: string;
  enabled: boolean;
  partnerId: string | null;
  customerRatePerKg: number | null;
  customerFixed: number;
  customerFixedXof: number;
  minBillableKg: number;
  supplierRatePerKg: number | null;
  internalCostXof: number;
  minDays: number | null;
  maxDays: number | null;
  /** Prix client minimum (FCFA) ; null si incomplet (tarif ou taux de change manquant). */
  fromXof: number | null;
  /** Note interne (ex. « tarif à confirmer »), jamais montrée aux clients. */
  note: string | null;
  /** Ce qui manque pour proposer la ville au paiement (vide = complète). */
  missing: string[];
  points: AdminPoint[];
}
export interface AdminCountry { code: string; name: string; enabled: boolean; currency: string; minDays: number | null; maxDays: number | null; cities: AdminCity[] }
export interface AdminFxRate { currency: string; auto: number | null; source: string | null; fetchedAt: string | null; manual: number | null; manualAt: string | null; fixed: boolean; effective: number | null }
export interface PackagingFormat { name: string; weightG: number; maxContentG: number | null }
export interface WeightRule { id: string; category: string; subcategory: string; keyword: string; weightG: number; label: string }
export interface VolumeRule { id: string; category: string; keyword: string; ml: number; weightG: number; label: string }

export interface AdminOverview {
  enabled: boolean;
  cardLive: boolean;
  cardFeePercent: number | null;
  fx: AdminFxRate[];
  weights: { defaultItemG: number; packaging: PackagingFormat[] };
  weightRules: WeightRule[];
  volumeRules: VolumeRule[];
  productWeights: { id: string; productId: string; variantId: string | null; weightG: number; name: string; reference: string | null }[];
  partners: AdminPartner[];
  countries: AdminCountry[];
  categoryRules: { country: string; category: string; subcategory: string; eligible: boolean; note: string | null }[];
  productRules: { country: string; productId: string; eligible: boolean; name: string; reference: string | null }[];
}

export function parsePartner(p: Record<string, unknown>): AdminPartner {
  return {
    id: String(p.id), name: String(p.name), contactName: strOrNull(p.contactName), phone: strOrNull(p.phone), email: strOrNull(p.email),
    currency: String(p.currency ?? 'EUR'), billingBasis: (p.billingBasis as BillingBasis) ?? 'cumulative', billingRounding: (p.billingRounding as BillingRounding) ?? 'exact',
    billingMinKg: num(p.billingMinKg), billingPricing: (p.billingPricing as BillingPricing) ?? 'per_kg', flatAmount: numOrNull(p.flatAmount),
    tiers: arr(p.tiers).map((t) => ({ fromKg: num(t.fromKg), ratePerKg: num(t.ratePerKg) })),
    allowsMultiDestination: p.allowsMultiDestination === true, terms: strOrNull(p.terms), active: p.active !== false,
  };
}

export async function fetchAdminInternational(): Promise<{ supported: false } | { supported: true; overview?: AdminOverview; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_overview');
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendly(error, 'Impossible de charger Ezial International.') };
  }
  const v = (data ?? {}) as Record<string, unknown>;
  const w = (v.weights ?? {}) as Record<string, unknown>;
  return {
    supported: true,
    overview: {
      enabled: v.enabled === true,
      cardLive: v.cardLive === true,
      cardFeePercent: numOrNull(v.cardFeePercent),
      fx: arr(v.fx).map((r) => ({
        currency: String(r.currency), auto: numOrNull(r.auto), source: strOrNull(r.source), fetchedAt: strOrNull(r.fetchedAt),
        manual: numOrNull(r.manual), manualAt: strOrNull(r.manualAt), fixed: r.fixed === true, effective: numOrNull(r.effective),
      })),
      weights: {
        defaultItemG: num(w.defaultItemG),
        packaging: arr(w.packaging).map((f) => ({ name: String(f.name ?? ''), weightG: num(f.weightG), maxContentG: numOrNull(f.maxContentG) })),
      },
      weightRules: arr(v.weightRules).map((r) => ({
        id: String(r.id), category: String(r.category), subcategory: String(r.subcategory ?? ''), keyword: String(r.keyword ?? ''), weightG: num(r.weightG), label: String(r.label),
      })),
      volumeRules: arr(v.volumeRules).map((r) => ({
        id: String(r.id), category: String(r.category), keyword: String(r.keyword ?? ''), ml: num(r.ml), weightG: num(r.weightG), label: String(r.label),
      })),
      productWeights: arr(v.productWeights).map((r) => ({
        id: String(r.id), productId: String(r.productId), variantId: strOrNull(r.variantId), weightG: num(r.weightG), name: String(r.name), reference: strOrNull(r.reference),
      })),
      partners: arr(v.partners).map(parsePartner),
      countries: arr(v.countries).map((c) => ({
        code: String(c.code), name: String(c.name), enabled: c.enabled === true, currency: String(c.currency ?? 'EUR'),
        minDays: numOrNull(c.minDays), maxDays: numOrNull(c.maxDays),
        cities: arr(c.cities).map((ci) => ({
          id: String(ci.id), name: String(ci.name), enabled: ci.enabled === true, partnerId: strOrNull(ci.partnerId),
          customerRatePerKg: numOrNull(ci.customerRatePerKg), customerFixed: num(ci.customerFixed), customerFixedXof: num(ci.customerFixedXof),
          minBillableKg: num(ci.minBillableKg), supplierRatePerKg: numOrNull(ci.supplierRatePerKg), internalCostXof: num(ci.internalCostXof),
          minDays: numOrNull(ci.minDays), maxDays: numOrNull(ci.maxDays), fromXof: numOrNull(ci.fromXof),
          note: strOrNull(ci.note), missing: (Array.isArray(ci.missing) ? ci.missing : []).map(String),
          points: arr(ci.points).map((p) => ({ ...parsePoint(p), note: strOrNull(p.note), enabled: p.enabled === true })),
        })),
      })),
      categoryRules: arr(v.categoryRules).map((r) => ({
        country: String(r.country ?? '*'), category: String(r.category), subcategory: String(r.subcategory ?? ''), eligible: r.eligible === true, note: strOrNull(r.note),
      })),
      productRules: arr(v.productRules).map((r) => ({
        country: String(r.country ?? '*'), productId: String(r.productId), eligible: r.eligible === true, name: String(r.name), reference: strOrNull(r.reference),
      })),
    },
  };
}

export type AdminSaveKind = 'settings' | 'country' | 'city' | 'point' | 'partner' | 'fx' | 'weights' | 'weight_rule' | 'volume_rule' | 'product_weight' | 'category_rule' | 'product_rule';

export async function adminIntlSave(kind: AdminSaveKind, data: Record<string, unknown>): Promise<{ error?: string; id?: string }> {
  const { data: res, error } = await supabase.rpc('admin_intl_save', { p_kind: kind, p_data: data });
  if (error) return { error: friendly(error, 'Enregistrement impossible.') };
  return { id: (res as { id?: string } | null)?.id ?? undefined };
}

export interface AdminIntlOrder {
  orderId: string;
  orderNumber: string;
  parcelCode: string | null;
  createdAt: string;
  orderStatus: string;
  paid: boolean;
  total: number;
  feeXof: number;
  priceDisplay: number;
  currency: string;
  status: ShipmentStatus;
  incident: ShipmentIncident | null;
  weightGrams: number | null;
  estimatedWeightG: number | null;
  countryCode: string;
  cityId: string;
  city: string;
  country: string;
  partnerId: string | null;
  partnerName: string | null;
  pickupPoint: string | null;
  pickupAddress: string | null;
  pickupPostalCode: string | null;
  pickupPhone: string | null;
  recipientName: string;
  recipientPhone: string;
  buyerName: string;
  buyerPhone: string | null;
  batchId: string | null;
  batchReference: string | null;
  batchStatus: string | null;
  shops: { name: string; status: string }[];
  readyToShip: boolean;
  itemsCount: number;
  /** Marge de l'expédition (FCFA) : prix − coût interne − coût GP (réel si le groupage est payé, sinon estimé). */
  margin: { marginXof: number | null; supplierCostXof: number | null; internalCostXof: number; provisional: boolean } | null;
}

export async function fetchAdminIntlOrders(includeDone = false): Promise<{ orders: AdminIntlOrder[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_orders', { p_include_done: includeDone });
  if (error) return { orders: [], error: friendly(error, 'Impossible de charger les commandes internationales.') };
  return {
    orders: arr(data).map((o) => ({
      orderId: String(o.orderId), orderNumber: String(o.orderNumber ?? ''), parcelCode: strOrNull(o.parcelCode), createdAt: String(o.createdAt),
      orderStatus: String(o.orderStatus), paid: o.paid === true, total: num(o.total), feeXof: num(o.feeXof), priceDisplay: num(o.priceDisplay),
      currency: String(o.currency ?? 'EUR'), status: o.status as ShipmentStatus, incident: (o.incident as ShipmentIncident | null) ?? null,
      weightGrams: numOrNull(o.weightGrams), estimatedWeightG: numOrNull(o.estimatedWeightG), countryCode: String(o.countryCode),
      cityId: String(o.cityId), city: String(o.city), country: String(o.country), partnerId: strOrNull(o.partnerId), partnerName: strOrNull(o.partnerName),
      pickupPoint: strOrNull(o.pickupPoint), pickupAddress: strOrNull(o.pickupAddress), pickupPostalCode: strOrNull(o.pickupPostalCode), pickupPhone: strOrNull(o.pickupPhone),
      recipientName: String(o.recipientName ?? ''), recipientPhone: String(o.recipientPhone ?? ''), buyerName: String(o.buyerName ?? ''),
      buyerPhone: strOrNull(o.buyerPhone), batchId: strOrNull(o.batchId), batchReference: strOrNull(o.batchReference), batchStatus: strOrNull(o.batchStatus),
      shops: arr(o.shops).map((s) => ({ name: String(s.name), status: String(s.status) })),
      readyToShip: o.readyToShip === true, itemsCount: num(o.itemsCount),
      margin: o.margin && typeof o.margin === 'object' ? (() => {
        const m = o.margin as Record<string, unknown>;
        return { marginXof: numOrNull(m.marginXof), supplierCostXof: numOrNull(m.supplierCostXof), internalCostXof: num(m.internalCostXof), provisional: m.provisional !== false };
      })() : null,
    })),
  };
}

/** Mise à jour groupée : { status }, { incident } (null = résolu), { weightGrams }, { removeFromBatch: true }. */
export async function adminIntlUpdate(orderIds: string[], patch: Record<string, unknown>): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_intl_update', { p_order_ids: orderIds, p_patch: patch });
  return error ? { error: friendly(error, 'Mise à jour impossible.') } : {};
}

export async function adminIntlCreateBatch(orderIds: string[]): Promise<{ error?: string; reference?: string; id?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_batch_create', { p_order_ids: orderIds });
  if (error) return { error: friendly(error, 'Création du groupage impossible.') };
  const v = (data ?? {}) as { id?: string; reference?: string };
  return { id: v.id, reference: v.reference };
}

/** Champs : status, departureDate, carrierReference, paidAmount, paidCurrency, paidXof, paymentMethod, paymentReference, receiptUrl, extraFeesXof, notes. */
export async function adminIntlUpdateBatch(batchId: string, patch: Record<string, unknown>): Promise<{ error?: string; budget?: BatchBudget }> {
  const { data, error } = await supabase.rpc('admin_intl_batch_update', { p_batch_id: batchId, p_patch: patch });
  if (error) return { error: friendly(error, 'Mise à jour du groupage impossible.') };
  return { budget: parseBudget((data as { budget?: unknown } | null)?.budget) };
}

export interface BatchBudget {
  orders: number;
  parcels: number;
  estimatedWeightG: number;
  realWeightG: number;
  missingWeights: number;
  budgetWeightG: number;
  billableKg: number;
  currency: string;
  supplierRatePerKg: number | null;
  forecastCost: number;
  forecastCostXof: number | null;
  provisional: boolean;
  revenueXof: number;
  internalCostXof: number;
  paymentFeesXof: number;
  forecastMarginXof: number | null;
  paidXof: number | null;
  extraFeesXof: number | null;
  actualMarginXof: number | null;
  varianceXof: number | null;
}

export function parseBudget(raw: unknown): BatchBudget {
  const b = (raw ?? {}) as Record<string, unknown>;
  return {
    orders: num(b.orders), parcels: num(b.parcels), estimatedWeightG: num(b.estimatedWeightG), realWeightG: num(b.realWeightG),
    missingWeights: num(b.missingWeights), budgetWeightG: num(b.budgetWeightG), billableKg: num(b.billableKg), currency: String(b.currency ?? 'EUR'),
    supplierRatePerKg: numOrNull(b.supplierRatePerKg), forecastCost: num(b.forecastCost), forecastCostXof: numOrNull(b.forecastCostXof),
    provisional: b.provisional === true, revenueXof: num(b.revenueXof), internalCostXof: num(b.internalCostXof), paymentFeesXof: num(b.paymentFeesXof),
    forecastMarginXof: numOrNull(b.forecastMarginXof), paidXof: numOrNull(b.paidXof), extraFeesXof: numOrNull(b.extraFeesXof),
    actualMarginXof: numOrNull(b.actualMarginXof), varianceXof: numOrNull(b.varianceXof),
  };
}

export interface AdminBatch {
  id: string;
  reference: string;
  status: string;
  cityId: string | null;
  city: string;
  country: string;
  countryCode: string | null;
  partnerId: string | null;
  partnerName: string | null;
  departureDate: string | null;
  carrierReference: string | null;
  paidAmount: number | null;
  paidCurrency: string | null;
  paidXof: number | null;
  paymentMethod: string | null;
  paymentReference: string | null;
  receiptUrl: string | null;
  extraFeesXof: number | null;
  notes: string | null;
  createdAt: string;
  budget: BatchBudget;
}

export async function fetchAdminBatches(): Promise<{ batches: AdminBatch[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_batches');
  if (error) return { batches: [], error: friendly(error, 'Impossible de charger les groupages.') };
  return {
    batches: arr(data).map((b) => ({
      id: String(b.id), reference: String(b.reference), status: String(b.status), cityId: strOrNull(b.cityId), city: String(b.city ?? ''),
      country: String(b.country ?? ''), countryCode: strOrNull(b.countryCode), partnerId: strOrNull(b.partnerId), partnerName: strOrNull(b.partnerName),
      departureDate: strOrNull(b.departureDate), carrierReference: strOrNull(b.carrierReference), paidAmount: numOrNull(b.paidAmount),
      paidCurrency: strOrNull(b.paidCurrency), paidXof: numOrNull(b.paidXof), paymentMethod: strOrNull(b.paymentMethod),
      paymentReference: strOrNull(b.paymentReference), receiptUrl: strOrNull(b.receiptUrl), extraFeesXof: numOrNull(b.extraFeesXof),
      notes: strOrNull(b.notes), createdAt: String(b.createdAt), budget: parseBudget(b.budget),
    })),
  };
}

export interface SimulationInput {
  mode: 'order' | 'batch';
  cityId: string;
  items?: CartLine[];
  weightG?: number;
  orders?: number;
  avgWeightG?: number;
  weightsG?: number[];
  customerRatePerKg?: number;
  customerFixed?: number;
  customerFixedXof?: number;
  minBillableKg?: number;
  supplierRatePerKg?: number;
  internalCostXof?: number;
  billing?: { basis?: BillingBasis; rounding?: BillingRounding; minKg?: number; pricing?: BillingPricing; flatAmount?: number; tiers?: Tier[]; ratePerKg?: number };
}

export interface SimulationResult {
  currency: string;
  fxXofPerUnit: number;
  orders: number;
  weightsG: number[];
  totalWeightG: number;
  revenueXof: number;
  revenueDisplay: number;
  supplierBillableKg: number;
  supplierCost: number;
  supplierCostXof: number;
  internalCostXof: number;
  marginXof: number;
  marginPercent: number | null;
  breakEvenOrders: number | null;
}

/** Simulateur de rentabilité (aucune écriture en base). */
export async function adminIntlSimulate(input: SimulationInput): Promise<{ result?: SimulationResult; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_simulate', { p: input });
  if (error) return { error: friendly(error, 'Simulation impossible.') };
  const v = (data ?? {}) as Record<string, unknown>;
  return {
    result: {
      currency: String(v.currency ?? 'EUR'), fxXofPerUnit: num(v.fxXofPerUnit), orders: num(v.orders),
      weightsG: (Array.isArray(v.weightsG) ? v.weightsG : []).map(num), totalWeightG: num(v.totalWeightG),
      revenueXof: num(v.revenueXof), revenueDisplay: num(v.revenueDisplay), supplierBillableKg: num(v.supplierBillableKg),
      supplierCost: num(v.supplierCost), supplierCostXof: num(v.supplierCostXof), internalCostXof: num(v.internalCostXof),
      marginXof: num(v.marginXof), marginPercent: numOrNull(v.marginPercent), breakEvenOrders: numOrNull(v.breakEvenOrders),
    },
  };
}

export interface FinanceGroup { name: string; orders: number; revenueXof: number }
export interface AdminIntlFinance {
  orders: number;
  customerPaidXof: number;
  shippingRevenueXof: number;
  productsXof: number;
  commissionsXof: number;
  internalCostXof: number;
  paymentFeesXof: number;
  cardFeePercent: number;
  gpPaidXof: number;
  transportCostXof: number;
  handlingCostXof: number;
  avgWeightG: number | null;
  avgWeightGapG: number | null;
  weighedOrders: number;
  weightGrams: number;
  avgTransitDays: number | null;
  ordersPerBatch: number | null;
  byCountry: FinanceGroup[];
  byCity: FinanceGroup[];
  byPartner: FinanceGroup[];
}

export async function fetchAdminIntlFinance(fromIso: string | null, toIso: string | null): Promise<{ finance?: AdminIntlFinance; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_finance', { p_from: fromIso, p_to: toIso });
  if (error) return { error: friendly(error, 'Impossible de calculer la rentabilité.') };
  const v = (data ?? {}) as Record<string, unknown>;
  const groups = (g: unknown): FinanceGroup[] => arr(g).map((x) => ({ name: String(x.name), orders: num(x.orders), revenueXof: num(x.revenueXof) }));
  return {
    finance: {
      orders: num(v.orders), customerPaidXof: num(v.customerPaidXof), shippingRevenueXof: num(v.shippingRevenueXof), productsXof: num(v.productsXof),
      commissionsXof: num(v.commissionsXof), internalCostXof: num(v.internalCostXof), paymentFeesXof: num(v.paymentFeesXof), cardFeePercent: num(v.cardFeePercent),
      gpPaidXof: num(v.gpPaidXof), transportCostXof: num(v.transportCostXof), handlingCostXof: num(v.handlingCostXof),
      avgWeightG: numOrNull(v.avgWeightG), avgWeightGapG: numOrNull(v.avgWeightGapG), weighedOrders: num(v.weighedOrders), weightGrams: num(v.weightGrams),
      avgTransitDays: numOrNull(v.avgTransitDays), ordersPerBatch: numOrNull(v.ordersPerBatch),
      byCountry: groups(v.byCountry), byCity: groups(v.byCity), byPartner: groups(v.byPartner),
    },
  };
}

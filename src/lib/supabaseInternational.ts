import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Ezial International — « Retrait GP » (expédition groupée, retrait dans une ville desservie).
// Toutes les règles (ouverture de l'offre, éligibilité, forfait, carte obligatoire, statuts) sont appliquées par la base
// (docs/sql/international-1-retrait-gp.sql). Ce fichier ne fait qu'appeler les fonctions prévues pour le navigateur.

export { XOF_PER_EUR, xofToEur, formatEur, formatDays, normalizeCity, matchServedCity } from './internationalCore';

export interface PickupPoint {
  id: string;
  name: string;
  address: string | null;
  postalCode: string | null;
  hours: string | null;
  instructions: string | null;
}
export interface IntlCity { id: string; name: string; pickupPoints: PickupPoint[] }
export interface IntlCountry { code: string; name: string; feeEur: number; feeXof: number; minDays: number | null; maxDays: number | null; cities: IntlCity[] }

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : num(v));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function parseCountries(raw: unknown): IntlCountry[] {
  return (Array.isArray(raw) ? raw : []).map((c: Record<string, unknown>) => ({
    code: String(c.code), name: String(c.name), feeEur: num(c.feeEur), feeXof: num(c.feeXof),
    minDays: numOrNull(c.minDays), maxDays: numOrNull(c.maxDays),
    cities: (Array.isArray(c.cities) ? c.cities : []).map((ci: Record<string, unknown>) => ({
      id: String(ci.id), name: String(ci.name),
      pickupPoints: (Array.isArray(ci.pickupPoints) ? ci.pickupPoints : []).map((p: Record<string, unknown>) => ({
        id: String(p.id), name: String(p.name), address: strOrNull(p.address), postalCode: strOrNull(p.postalCode),
        hours: strOrNull(p.hours), instructions: strOrNull(p.instructions),
      })),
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
  categories: { category: string; subcategory: string; eligible: boolean; note: string | null }[];
}

/** Contenu public de la page « Retrait GP » (vide tant que l'offre n'est pas activée pour tous). */
export async function fetchPublicInternationalInfo(): Promise<PublicInternationalInfo> {
  try {
    const { data, error } = await supabase.rpc('international_public_info');
    const v = (data ?? {}) as Record<string, unknown>;
    if (error || v.enabled !== true) return { enabled: false, countries: [], categories: [] };
    return {
      enabled: true,
      countries: parseCountries(v.countries),
      categories: (Array.isArray(v.categories) ? v.categories : []).map((r: Record<string, unknown>) => ({
        category: String(r.category), subcategory: String(r.subcategory ?? ''), eligible: r.eligible === true, note: strOrNull(r.note),
      })),
    };
  } catch {
    return { enabled: false, countries: [], categories: [] };
  }
}

/** Éligibilité de chaque produit du panier (productId → expédiable). */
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
  cityId: string;
  pickupPointId: string;
  recipientName: string;
  recipientPhone: string;
  buyerResidence?: { country?: string; city?: string; address?: string; postalCode?: string };
}

/** Crée une commande Retrait GP (create_order de la base + forfait d'expédition) ; même réponse que createOrderInSupabase. */
export async function createInternationalOrder(payload: Record<string, unknown>, intl: InternationalOrderInput): Promise<{ result: Record<string, unknown> } | { error: string }> {
  const { data, error } = await supabase.rpc('create_international_order', { payload: { ...payload, ...intl } });
  if (error) {
    if (error.code === 'P0001' && error.message) return { error: error.message };
    return { error: 'La commande n’a pas pu être enregistrée. Vérifiez votre connexion et réessayez.' };
  }
  return { result: data as Record<string, unknown> };
}

export type ShipmentStatus = 'collecting' | 'handed_over' | 'in_transit' | 'available' | 'picked_up';
export type ShipmentIncident = 'delayed' | 'lost' | 'damaged' | 'unclaimed';

export interface MyShipment {
  status: ShipmentStatus;
  incident: ShipmentIncident | null;
  country: string;
  city: string;
  feeEur: number;
  feeXof: number;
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
      country: String(v.country), city: String(v.city), feeEur: num(v.feeEur), feeXof: num(v.feeXof),
      minDays: numOrNull(v.minDays), maxDays: numOrNull(v.maxDays),
      recipientName: String(v.recipientName ?? ''), recipientPhone: String(v.recipientPhone ?? ''),
      pickupPoint: pp ? { name: String(pp.name), address: strOrNull(pp.address), postalCode: strOrNull(pp.postalCode), hours: strOrNull(pp.hours), instructions: strOrNull(pp.instructions) } : null,
      history: (Array.isArray(v.history) ? v.history : []).map((h: Record<string, unknown>) => ({
        status: (h.status as ShipmentStatus | null) ?? null, incident: strOrNull(h.incident), at: String(h.at),
      })),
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
};

// ─── Ezial Admin ──────────────────────────────────────────────────────────

export const ADMIN_STATUS_LABELS: Record<ShipmentStatus, string> = {
  collecting: 'Collecte / préparation',
  handed_over: 'Remis au partenaire',
  in_transit: 'En transit',
  available: 'Disponible au point de retrait',
  picked_up: 'Récupéré par le client',
};

export const BATCH_STATUS_LABELS: Record<string, string> = {
  open: 'En constitution',
  handed_over: 'Remis au partenaire',
  in_transit: 'En transit',
  available: 'Arrivé au point de retrait',
  closed: 'Clôturé',
};

export interface AdminPoint extends PickupPoint { phone: string | null; enabled: boolean }
export interface AdminCity { id: string; name: string; enabled: boolean; points: AdminPoint[] }
export interface AdminCountry { code: string; name: string; enabled: boolean; feeEur: number; feeXof: number; minDays: number | null; maxDays: number | null; partnerName: string | null; cities: AdminCity[] }
export interface AdminOverview {
  enabled: boolean;
  cardLive: boolean;
  countries: AdminCountry[];
  categoryRules: { category: string; subcategory: string; eligible: boolean; note: string | null }[];
  productRules: { productId: string; eligible: boolean; name: string; reference: string | null }[];
}

function friendly(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code === 'P0001' && error.message) return error.message;
  return fallback;
}

export async function fetchAdminInternational(): Promise<{ supported: false } | { supported: true; overview?: AdminOverview; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_overview');
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendly(error, 'Impossible de charger les expéditions internationales.') };
  }
  const v = (data ?? {}) as Record<string, unknown>;
  return {
    supported: true,
    overview: {
      enabled: v.enabled === true,
      cardLive: v.cardLive === true,
      countries: (Array.isArray(v.countries) ? v.countries : []).map((c: Record<string, unknown>) => ({
        code: String(c.code), name: String(c.name), enabled: c.enabled === true, feeEur: num(c.feeEur), feeXof: num(c.feeXof),
        minDays: numOrNull(c.minDays), maxDays: numOrNull(c.maxDays), partnerName: strOrNull(c.partnerName),
        cities: (Array.isArray(c.cities) ? c.cities : []).map((ci: Record<string, unknown>) => ({
          id: String(ci.id), name: String(ci.name), enabled: ci.enabled === true,
          points: (Array.isArray(ci.points) ? ci.points : []).map((p: Record<string, unknown>) => ({
            id: String(p.id), name: String(p.name), address: strOrNull(p.address), postalCode: strOrNull(p.postalCode), phone: strOrNull(p.phone),
            hours: strOrNull(p.hours), instructions: strOrNull(p.instructions), enabled: p.enabled === true,
          })),
        })),
      })),
      categoryRules: (Array.isArray(v.categoryRules) ? v.categoryRules : []).map((r: Record<string, unknown>) => ({
        category: String(r.category), subcategory: String(r.subcategory ?? ''), eligible: r.eligible === true, note: strOrNull(r.note),
      })),
      productRules: (Array.isArray(v.productRules) ? v.productRules : []).map((r: Record<string, unknown>) => ({
        productId: String(r.productId), eligible: r.eligible === true, name: String(r.name), reference: strOrNull(r.reference),
      })),
    },
  };
}

export type AdminSaveKind = 'settings' | 'country' | 'city' | 'point' | 'category_rule' | 'product_rule';

export async function adminIntlSave(kind: AdminSaveKind, data: Record<string, unknown>): Promise<{ error?: string; id?: string }> {
  const { data: res, error } = await supabase.rpc('admin_intl_save', { p_kind: kind, p_data: data });
  if (error) return { error: friendly(error, 'Enregistrement impossible.') };
  return { id: (res as { id?: string } | null)?.id ?? undefined };
}

export interface AdminIntlOrder {
  orderId: string;
  orderNumber: string;
  createdAt: string;
  orderStatus: string;
  paid: boolean;
  total: number;
  feeXof: number;
  feeEur: number;
  status: ShipmentStatus;
  incident: ShipmentIncident | null;
  weightGrams: number | null;
  countryCode: string;
  cityId: string;
  city: string;
  country: string;
  pickupPoint: string | null;
  pickupAddress: string | null;
  pickupPostalCode: string | null;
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
}

export async function fetchAdminIntlOrders(includeDone = false): Promise<{ orders: AdminIntlOrder[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_orders', { p_include_done: includeDone });
  if (error) return { orders: [], error: friendly(error, 'Impossible de charger les commandes internationales.') };
  return {
    orders: (Array.isArray(data) ? data : []).map((o: Record<string, unknown>) => ({
      orderId: String(o.orderId), orderNumber: String(o.orderNumber ?? ''), createdAt: String(o.createdAt), orderStatus: String(o.orderStatus),
      paid: o.paid === true, total: num(o.total), feeXof: num(o.feeXof), feeEur: num(o.feeEur), status: o.status as ShipmentStatus,
      incident: (o.incident as ShipmentIncident | null) ?? null, weightGrams: numOrNull(o.weightGrams), countryCode: String(o.countryCode),
      cityId: String(o.cityId), city: String(o.city), country: String(o.country), pickupPoint: strOrNull(o.pickupPoint),
      pickupAddress: strOrNull(o.pickupAddress), pickupPostalCode: strOrNull(o.pickupPostalCode),
      recipientName: String(o.recipientName ?? ''), recipientPhone: String(o.recipientPhone ?? ''), buyerName: String(o.buyerName ?? ''),
      buyerPhone: strOrNull(o.buyerPhone), batchId: strOrNull(o.batchId), batchReference: strOrNull(o.batchReference), batchStatus: strOrNull(o.batchStatus),
      shops: (Array.isArray(o.shops) ? o.shops : []).map((s: Record<string, unknown>) => ({ name: String(s.name), status: String(s.status) })),
      readyToShip: o.readyToShip === true, itemsCount: num(o.itemsCount),
    })),
  };
}

export async function adminIntlUpdate(orderIds: string[], patch: Record<string, unknown>): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_intl_update', { p_order_ids: orderIds, p_patch: patch });
  return error ? { error: friendly(error, 'Mise à jour impossible.') } : {};
}

export async function adminIntlCreateBatch(orderIds: string[]): Promise<{ error?: string; reference?: string; id?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_batch_create', { p_order_ids: orderIds });
  if (error) return { error: friendly(error, 'Création du lot impossible.') };
  const v = (data ?? {}) as { id?: string; reference?: string };
  return { id: v.id, reference: v.reference };
}

export async function adminIntlUpdateBatch(batchId: string, patch: Record<string, unknown>): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_intl_batch_update', { p_batch_id: batchId, p_patch: patch });
  return error ? { error: friendly(error, 'Mise à jour du lot impossible.') } : {};
}

export interface AdminBatch {
  id: string;
  reference: string;
  status: string;
  cityId: string;
  city: string;
  country: string;
  departureDate: string | null;
  carrierReference: string | null;
  transportCostXof: number | null;
  handlingCostXof: number | null;
  createdAt: string;
  orders: number;
  weightGrams: number | null;
  missingWeights: number;
  revenueXof: number;
  marginXof: number;
}

export async function fetchAdminBatches(): Promise<{ batches: AdminBatch[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_batches');
  if (error) return { batches: [], error: friendly(error, 'Impossible de charger les lots.') };
  return {
    batches: (Array.isArray(data) ? data : []).map((b: Record<string, unknown>) => ({
      id: String(b.id), reference: String(b.reference), status: String(b.status), cityId: String(b.cityId), city: String(b.city), country: String(b.country),
      departureDate: strOrNull(b.departureDate), carrierReference: strOrNull(b.carrierReference), transportCostXof: numOrNull(b.transportCostXof),
      handlingCostXof: numOrNull(b.handlingCostXof), createdAt: String(b.createdAt), orders: num(b.orders), weightGrams: numOrNull(b.weightGrams),
      missingWeights: num(b.missingWeights), revenueXof: num(b.revenueXof), marginXof: num(b.marginXof),
    })),
  };
}

export interface AdminIntlFinance {
  orders: number;
  customerPaidXof: number;
  shippingRevenueXof: number;
  productsXof: number;
  commissionsXof: number;
  transportCostXof: number;
  handlingCostXof: number;
  weightGrams: number;
  weighedOrders: number;
}

export async function fetchAdminIntlFinance(fromIso: string | null, toIso: string | null): Promise<{ finance?: AdminIntlFinance; error?: string }> {
  const { data, error } = await supabase.rpc('admin_intl_finance', { p_from: fromIso, p_to: toIso });
  if (error) return { error: friendly(error, 'Impossible de calculer la rentabilité.') };
  const v = (data ?? {}) as Record<string, unknown>;
  return {
    finance: {
      orders: num(v.orders), customerPaidXof: num(v.customerPaidXof), shippingRevenueXof: num(v.shippingRevenueXof), productsXof: num(v.productsXof),
      commissionsXof: num(v.commissionsXof), transportCostXof: num(v.transportCostXof), handlingCostXof: num(v.handlingCostXof),
      weightGrams: num(v.weightGrams), weighedOrders: num(v.weighedOrders),
    },
  };
}

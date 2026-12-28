// Arrêts fournisseur d'une mission Ezial Livreur — code pur (aucun accès
// réseau), testé par driverSupplierStopsCore.test.mjs. Les données viennent
// de driver_mission_supplier_stops() : jamais de prix ni de montant dû.

export type SupplierStopStatus = 'pending' | 'en_route' | 'picked_up';

export interface SupplierStopItem {
  name: string;
  quantity: number;
  options: string;
  imagePath: string | null;
}

export interface SupplierStop {
  stopId: string;
  order: number;
  status: SupplierStopStatus;
  supplierName: string;
  address: string;
  zone: string;
  neighborhood: string;
  latitude: number | null;
  longitude: number | null;
  instructions: string;
  phone: string;
  slotText: string;
  reference: string;
  items: SupplierStopItem[];
}

export const SUPPLIER_STOP_STATUS_LABELS: Record<SupplierStopStatus, string> = {
  pending: 'À collecter',
  en_route: 'En route vers le fournisseur',
  picked_up: 'Collecté',
};

export const SUPPLIERS_FIRST_MESSAGE = 'Collectez d\'abord tous les fournisseurs.';

const asText = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function asCoord(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function asStatus(v: unknown): SupplierStopStatus {
  return v === 'en_route' || v === 'picked_up' ? v : 'pending';
}

function asOptions(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (v && typeof v === 'object') {
    return Object.values(v as Record<string, unknown>)
      .filter((x) => typeof x === 'string' || typeof x === 'number')
      .map((x) => String(x).trim())
      .filter(Boolean)
      .join(' · ');
  }
  return '';
}

/** Transforme la réponse brute de la RPC en arrêts triés par ordre, sans aucun champ financier. */
export function normalizeSupplierStops(raw: unknown): SupplierStop[] {
  if (!Array.isArray(raw)) return [];
  const stops: SupplierStop[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const row = r as Record<string, unknown>;
    const stopId = asText(row.stopId);
    if (!stopId) continue;
    const items = Array.isArray(row.items)
      ? (row.items as unknown[])
        .filter((i): i is Record<string, unknown> => Boolean(i) && typeof i === 'object')
        .map((i) => ({
          name: asText(i.name),
          quantity: Number.isFinite(Number(i.quantity)) && Number(i.quantity) > 0 ? Number(i.quantity) : 1,
          options: asOptions(i.options),
          imagePath: asText(i.imagePath) || null,
        }))
      : [];
    stops.push({
      stopId,
      order: Number.isFinite(Number(row.order)) ? Number(row.order) : 0,
      status: asStatus(row.status),
      supplierName: asText(row.supplierName) || 'Fournisseur',
      address: asText(row.address),
      zone: asText(row.zone),
      neighborhood: asText(row.neighborhood),
      latitude: asCoord(row.latitude),
      longitude: asCoord(row.longitude),
      instructions: asText(row.instructions),
      phone: asText(row.phone),
      slotText: asText(row.slotText),
      reference: asText(row.reference),
      items,
    });
  }
  return stops.sort((a, b) => a.order - b.order);
}

export function supplierStopStatusLabel(status: SupplierStopStatus): string {
  return SUPPLIER_STOP_STATUS_LABELS[status];
}

/** Libellé du bouton d'action d'un arrêt, ou null s'il n'y a plus rien à faire. */
export function supplierStopActionLabel(status: SupplierStopStatus): string | null {
  if (status === 'pending') return 'En route vers le fournisseur';
  if (status === 'en_route') return 'Marchandise collectée';
  return null;
}

/** Quartier et adresse sur une ligne. */
export function supplierStopPlace(stop: Pick<SupplierStop, 'neighborhood' | 'zone' | 'address'>): string {
  return [stop.neighborhood || stop.zone, stop.address].filter(Boolean).join(' · ');
}

export function allSupplierStopsCollected(stops: readonly Pick<SupplierStop, 'status'>[]): boolean {
  return stops.every((s) => s.status === 'picked_up');
}

/** Le départ en livraison n'est possible que si aucun arrêt fournisseur n'attend (aucun arrêt : comme avant). */
export function canStartDeliveryWithSuppliers(stops: readonly Pick<SupplierStop, 'status'>[]): boolean {
  return allSupplierStopsCollected(stops);
}

export function supplierStopsProgress(stops: readonly Pick<SupplierStop, 'status'>[]): { collected: number; total: number } {
  return { collected: stops.filter((s) => s.status === 'picked_up').length, total: stops.length };
}

/**
 * Boutiques où le livreur n'a RIEN à aller chercher : tous leurs articles sont chez des fournisseurs
 * (l'itinéraire de référence ne contient aucune collecte dans la boutique). Sans itinéraire ou sans
 * arrêt fournisseur, on ne suppose rien : l'écran garde la collecte en boutique.
 */
export function shopsServedBySuppliers(
  shopIds: readonly string[],
  routeStops: readonly { kind: string; shopIds: readonly string[] }[] | null | undefined,
  supplierStopCount: number,
): string[] {
  if (!routeStops || routeStops.length === 0 || supplierStopCount === 0) return [];
  const visited = new Set(routeStops.filter((s) => s.kind === 'pickup').flatMap((s) => s.shopIds));
  return shopIds.filter((id) => !visited.has(id));
}

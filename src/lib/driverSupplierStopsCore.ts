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

function asItems(raw: unknown): SupplierStopItem[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((i): i is Record<string, unknown> => Boolean(i) && typeof i === 'object')
    .map((i) => ({
      name: asText(i.name),
      quantity: Number.isFinite(Number(i.quantity)) && Number(i.quantity) > 0 ? Number(i.quantity) : 1,
      options: [asOptions(i.options), Number(i.waistCm) > 0 ? `Tour de taille ${String(i.waistCm).replace('.', ',')} cm` : ''].filter(Boolean).join(' · '),
      imagePath: asText(i.imagePath) || null,
    }));
}

/** Articles par point de collecte (driver_mission_items) : clé = fournisseur ou boutique. Aucun champ financier. */
export function normalizeMissionItems(raw: unknown): Map<string, SupplierStopItem[]> {
  const out = new Map<string, SupplierStopItem[]>();
  if (!Array.isArray(raw)) return out;
  for (const r of raw as unknown[]) {
    if (!r || typeof r !== 'object') continue;
    const id = asText((r as Record<string, unknown>).pointId);
    if (id) out.set(id, asItems((r as Record<string, unknown>).items));
  }
  return out;
}

/** « 1 article », « 3 articles » : combien de pièces à mettre dans les sacs. */
export function itemsCountLabel(items: readonly Pick<SupplierStopItem, 'quantity'>[]): string {
  const n = items.reduce((sum, i) => sum + i.quantity, 0);
  return `${String(n).replace('.', ',')} article${n > 1 ? 's' : ''}`;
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
    const items = asItems(row.items);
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

/**
 * Même question, par les articles : une boutique sans aucun article à remettre alors que des fournisseurs sont à
 * collecter n'est pas un arrêt. Utile quand un fournisseur n'a pas de position (l'itinéraire de référence le place alors
 * à l'adresse de la boutique : commande 125, 30 déc. 2026). Articles non chargés : on ne suppose rien.
 */
export function shopsWithoutItems(shopIds: readonly string[], itemsByPoint: ReadonlyMap<string, readonly unknown[]>, supplierStopCount: number): string[] {
  if (supplierStopCount === 0 || itemsByPoint.size === 0) return [];
  return shopIds.filter((id) => (itemsByPoint.get(id)?.length ?? 0) === 0);
}

/** « 4,3 km par la route, de la première collecte à l'arrivée ». Distance inconnue : rien, jamais d'estimation à vol d'oiseau. */
export function roadDistanceLabel(meters: number | null | undefined): string | null {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) return null;
  const km = Math.max(meters / 1000, 0.1).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${km} km par la route, de la première collecte à l’arrivée`;
}

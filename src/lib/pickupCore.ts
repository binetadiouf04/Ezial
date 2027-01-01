// Pick up : l'admin envoie un livreur récupérer des articles et les déposer au siège (docs/sql/pick-up.sql).
// Code pur, testé par pickupCore.test.mjs. Jamais de prix, de code ni de nom de cliente.

export type PickupStatus = 'available' | 'accepted' | 'deposited' | 'cancelled';
export interface PickupStop { id: string; name: string; phone: string; address: string; latitude: number | null; longitude: number | null; items: string[]; done: boolean }
export interface Pickup {
  id: string; kind: 'pickup' | 'return'; status: PickupStatus; note: string; createdAt: string; stops: PickupStop[];
  driverId: string | null; driverName: string; bonus: number | null;
}
export interface PickupPlace { kind: 'shop' | 'supplier'; id: string; name: string; zone: string; todo: string }
/** Un arrêt en cours de saisie. `place` : clé d'un lieu enregistré (« shop:… », « supplier:… ») ou « other ». */
export interface PickupStopDraft { place: string; name: string; phone: string; address: string; items: string }

export const PICKUP_STATUS_LABEL: Record<PickupStatus, string> = { available: 'En attente', accepted: 'En cours', deposited: 'Déposé', cancelled: 'Annulé' };
export const MAX_PICKUP_STOPS = 10;
export const MAX_PICKUP_ITEMS = 600;

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const coord = (v: unknown): number | null => { const n = v === null || v === undefined || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
const rows = (raw: unknown): Record<string, unknown>[] =>
  (Array.isArray(raw) ? raw : []).filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && typeof (x as Record<string, unknown>).id === 'string');

export function parsePickups(raw: unknown): Pickup[] {
  return rows(raw).filter((p) => text(p.status) in PICKUP_STATUS_LABEL).map((p) => ({
    id: p.id as string,
    kind: p.kind === 'return' ? 'return' as const : 'pickup' as const,
    status: p.status as PickupStatus,
    note: text(p.note),
    createdAt: text(p.createdAt),
    driverId: text(p.driverId) || null,
    driverName: text(p.driverName),
    bonus: typeof p.bonus === 'number' ? p.bonus : null,
    stops: rows(p.stops).map((s) => ({
      id: s.id as string, name: text(s.name), phone: text(s.phone), address: text(s.address),
      latitude: coord(s.latitude), longitude: coord(s.longitude), done: s.done === true,
      items: text(s.items).split('\n').map((l) => l.trim()).filter(Boolean),
    })),
  }));
}

export function parsePlaces(raw: unknown): PickupPlace[] {
  return rows(raw).filter((p) => p.kind === 'shop' || p.kind === 'supplier')
    .map((p) => ({ kind: p.kind as PickupPlace['kind'], id: p.id as string, name: text(p.name), zone: text(p.zone), todo: text(p.todo) }));
}

export const placeKey = (p: Pick<PickupPlace, 'kind' | 'id'>): string => `${p.kind}:${p.id}`;
export const emptyStop = (): PickupStopDraft => ({ place: '', name: '', phone: '', address: '', items: '' });

/** Arrêts remplis d'avance : les lieux où il reste des articles de colis offerts à prendre. */
export function suggestedStops(places: readonly PickupPlace[]): PickupStopDraft[] {
  return places.filter((p) => p.todo).slice(0, MAX_PICKUP_STOPS).map((p) => ({ ...emptyStop(), place: placeKey(p), items: p.todo.slice(0, MAX_PICKUP_ITEMS) }));
}

/** null si tout est bon, sinon le message (la base revérifie). */
export function pickupError(stops: readonly PickupStopDraft[]): string | null {
  if (stops.length === 0) return 'Ajoutez un arrêt.';
  for (const [i, s] of stops.entries()) {
    if (!s.place) return `Choisissez le lieu de l’arrêt ${i + 1}.`;
    if (s.place === 'other' && (!s.name.trim() || !s.address.trim())) return `Écrivez le nom et l’adresse de l’arrêt ${i + 1}.`;
    if (!s.items.trim()) return `Écrivez quoi récupérer à l’arrêt ${i + 1}.`;
  }
  return null;
}

export function pickupPayload(stops: readonly PickupStopDraft[]): Record<string, string>[] {
  return stops.map((s): Record<string, string> => {
    const items = s.items.trim();
    if (s.place === 'other') return { kind: 'other', name: s.name.trim(), phone: s.phone.trim(), address: s.address.trim(), items };
    const [kind, id] = s.place.split(':');
    return { kind, id, items };
  });
}

export const allCollected = (p: Pick<Pickup, 'stops'>): boolean => p.stops.length > 0 && p.stops.every((s) => s.done);

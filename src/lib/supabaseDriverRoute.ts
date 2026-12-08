import { supabase } from './supabaseClient';
import { isRpcMissing } from './supabaseFeatureDetect';
import type { RouteStop } from '@/shared/deliveryRoute';

// Itinéraire de référence d'une mission (fonction serveur driver_mission_route,
// docs/sql/livraison-itineraire-optimise.sql, section 5), réservé au livreur
// attribué. null : commande sans itinéraire enregistré (anciennes commandes)
// ou fonction pas encore installée → l'écran garde son affichage habituel.

export interface MissionRouteStop extends RouteStop {
  /** Collecte faite / siège passé / client livré (calculé par la base). */
  done: boolean;
  /** Collecte prête côté boutique (toujours vrai pour le siège et le client). */
  ready: boolean;
}

export interface MissionRoute {
  usesHub: boolean;
  totalMeters: number;
  hub: { name: string; address: string } | null;
  stops: MissionRouteStop[];
}

const KINDS = new Set(['pickup', 'hub', 'client']);

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
}

/** Normalise la réponse brute (nombres en texte, champs absents). null si inutilisable. */
export function normalizeMissionRoute(raw: unknown): MissionRoute | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.stops)) return null;
  const stops: MissionRouteStop[] = [];
  for (const item of r.stops) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const seq = num(s.seq);
    const lat = num(s.lat);
    const lng = num(s.lng);
    const kind = typeof s.kind === 'string' && KINDS.has(s.kind) ? (s.kind as RouteStop['kind']) : null;
    if (seq === null || lat === null || lng === null || !kind) continue;
    stops.push({
      seq,
      kind,
      key: typeof s.key === 'string' ? s.key : `${kind}-${seq}`,
      lat,
      lng,
      names: strings(s.names),
      shopIds: strings(s.shopIds),
      supplierIds: strings(s.supplierIds),
      legMeters: Math.max(0, num(s.legMeters) ?? 0),
      done: s.done === true,
      ready: s.ready !== false,
    });
  }
  if (stops.length === 0) return null;
  stops.sort((a, b) => a.seq - b.seq);
  const hubRaw = r.hub && typeof r.hub === 'object' ? (r.hub as Record<string, unknown>) : null;
  const totalMeters = num(r.totalMeters) ?? stops.reduce((sum, s) => sum + s.legMeters, 0);
  return {
    usesHub: r.usesHub === true,
    totalMeters: Math.max(0, totalMeters),
    hub: hubRaw
      ? {
        name: typeof hubRaw.name === 'string' ? hubRaw.name : '',
        address: typeof hubRaw.address === 'string' ? hubRaw.address : '',
      }
      : null,
    stops,
  };
}

export async function fetchMissionRoute(missionId: string): Promise<{ route: MissionRoute | null; error?: string }> {
  const { data, error } = await supabase.rpc('driver_mission_route', { p_mission_id: missionId });
  if (error) {
    // Fonction pas encore installée : la mission s'affiche comme avant.
    if (isRpcMissing(error)) return { route: null };
    return { route: null, error: error.code === 'P0001' ? error.message : 'Impossible de charger l\'itinéraire. Réessayez dans un instant.' };
  }
  return { route: normalizeMissionRoute(data) };
}

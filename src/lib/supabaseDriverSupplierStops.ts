import { supabase } from './supabaseClient';
import { isRpcMissing } from './supabaseFeatureDetect';
import { normalizeMissionItems, normalizeSupplierStops, type SupplierStop, type SupplierStopItem } from './driverSupplierStopsCore';

export type { SupplierStop } from './driverSupplierStopsCore';

// Arrêts fournisseur d'une mission acceptée (fonctions serveur réservées au
// livreur attribué). Aucun prix ni montant dû n'est renvoyé.
export async function fetchSupplierStops(missionId: string): Promise<{ stops: SupplierStop[]; error?: string }> {
  const { data, error } = await supabase.rpc('driver_mission_supplier_stops', { p_mission_id: missionId });
  if (error) {
    // Fonction pas encore installée : la mission s'affiche comme avant.
    if (isRpcMissing(error)) return { stops: [] };
    return { stops: [], error: error.code === 'P0001' ? error.message : 'Impossible de charger les fournisseurs. Réessayez dans un instant.' };
  }
  return { stops: normalizeSupplierStops(data) };
}

/** Articles à prendre à chaque point de collecte, avant et après l'acceptation. Vide si la lecture échoue : l'écran reste utilisable. */
export async function fetchMissionItems(missionId: string): Promise<Map<string, SupplierStopItem[]>> {
  const { data, error } = await supabase.rpc('driver_mission_items', { p_mission_id: missionId });
  return error ? new Map() : normalizeMissionItems(data);
}

/** Distance réelle par la route de la mission, en mètres ; null si elle n'est pas connue. */
export async function fetchMissionDistance(missionId: string): Promise<number | null> {
  const { data, error } = await supabase.rpc('driver_mission_distance', { p_mission_id: missionId });
  return error || typeof data !== 'number' ? null : data;
}

/** Téléphone des boutiques de la mission attribuée (boutique → numéro). Vide si la lecture échoue. */
export async function fetchMissionShopPhones(missionId: string): Promise<Record<string, string>> {
  const { data, error } = await supabase.rpc('driver_mission_shop_phones', { p_mission_id: missionId });
  return error || !data || typeof data !== 'object' ? {} : (data as Record<string, string>);
}

async function stopAction(fn: string, stopId: string, fallback: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc(fn, { p_stop_id: stopId });
  if (!error) return {};
  return { error: error.code === 'P0001' ? error.message : fallback };
}

export function markSupplierStopEnRoute(stopId: string): Promise<{ error?: string }> {
  return stopAction('driver_supplier_stop_en_route', stopId, 'Impossible d\'enregistrer le départ vers le fournisseur. Réessayez dans un instant.');
}

export function markSupplierStopPickedUp(stopId: string): Promise<{ error?: string }> {
  return stopAction('driver_supplier_stop_picked_up', stopId, 'Impossible de confirmer la collecte. Réessayez dans un instant.');
}

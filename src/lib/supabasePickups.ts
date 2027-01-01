import { supabase } from './supabaseClient';
import { parsePickups, parsePlaces, pickupPayload, type Pickup, type PickupPlace, type PickupStopDraft } from './pickupCore';

const RETRY = 'Vérifiez votre connexion et réessayez.';
const run = async (fn: string, args: Record<string, unknown>): Promise<string | null> => {
  const { error } = await supabase.rpc(fn, args);
  return error ? (error.code === 'P0001' ? error.message : RETRY) : null;
};

export async function fetchAdminPickups(): Promise<Pickup[] | null> {
  const { data, error } = await supabase.rpc('admin_pickups');
  return error ? null : parsePickups(data);
}
export async function fetchPickupPlaces(): Promise<PickupPlace[] | null> {
  const { data, error } = await supabase.rpc('admin_pickup_places');
  return error ? null : parsePlaces(data);
}
/** `requestId` reste le même tant que la demande n'a pas abouti : un double toucher ne crée jamais deux pick up. */
export const createPickup = (requestId: string, driverId: string | null, note: string, stops: readonly PickupStopDraft[]) =>
  run('admin_create_pickup', { p_request_id: requestId, p_driver_id: driverId, p_note: note, p_stops: pickupPayload(stops) });
export const closePickup = (id: string, action: 'cancel' | 'deposit') => run('admin_close_pickup', { p_id: id, p_action: action });

/** Livreur : null si la lecture échoue. */
export async function fetchDriverPickups(): Promise<Pickup[] | null> {
  const { data, error } = await supabase.rpc('driver_pickups');
  return error ? null : parsePickups(data);
}
export const acceptPickup = (id: string) => run('driver_accept_pickup', { p_id: id });
export const collectPickupStop = (stopId: string) => run('driver_pickup_stop_done', { p_stop_id: stopId });
export const depositPickup = (id: string) => run('driver_deposit_pickup', { p_id: id });

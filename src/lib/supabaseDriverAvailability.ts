import { supabase } from './supabaseClient';
import { parseAvailability, type DriverAvailability } from './driverAvailabilityCore';

/** Disponibilité du livreur connecté ; null s'il ne l'a jamais indiquée ou si la lecture échoue. */
export async function fetchOwnAvailability(): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('driver_availability');
  return error || typeof data !== 'boolean' ? null : data;
}

export async function saveOwnAvailability(available: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('driver_set_availability', { p_available: available });
  return error ? { error: 'Disponibilité non enregistrée. Vérifiez votre connexion et réessayez.' } : {};
}

/** Admin : disponibilité de chaque livreur. */
export async function fetchDriversAvailability(): Promise<Map<string, DriverAvailability>> {
  const { data, error } = await supabase.rpc('admin_driver_availability');
  return error ? new Map() : parseAvailability(data);
}

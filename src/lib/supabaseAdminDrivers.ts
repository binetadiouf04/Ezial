import { parseAdminDriverWallets, type AdminDriverWallet } from './adminDriverWalletCore';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

// Real, Supabase-backed driver management for the admin area — replaces
// the local mock array entirely (see ProContext's allDrivers/createDriver).

// Dashboard-assigned deploy slug (confirmed 2026-10 against the Edge
// Functions list) — this project's functions get an auto-generated slug
// that can differ from their source folder name, same as delete-account's
// "bright-api". create-driver.ts is actually deployed under "bright-function".
const CREATE_DRIVER_FUNCTION_SLUG = 'bright-function';

export interface AdminDriverSummary {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  phone: string | null;
  isSuspended: boolean;
  hasPinConfigured: boolean;
  createdAt: string;
  /** Zone de livraison : 'all' (Tout Dakar), 'centre' ou 'banlieue'. */
  zone: DriverZone;
}

export type DriverZone = 'all' | 'centre' | 'banlieue';
export const DRIVER_ZONE_LABELS: Record<DriverZone, string> = { all: 'Tout Dakar', centre: 'Dakar Centre', banlieue: 'Banlieue' };

interface ProfileRow {
  id: string;
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  phone: string | null;
  is_suspended: boolean;
  pin_setup_required: boolean;
  pin_hash: string | null;
  created_at: string;
  delivery_zone?: string | null;
}

function mapDriver(row: ProfileRow): AdminDriverSummary {
  return {
    id: row.id,
    firstName: row.first_name ?? '',
    lastName: row.last_name ?? '',
    username: row.username ?? '',
    phone: row.phone,
    isSuspended: row.is_suspended,
    // pin_hash is never selected here for real (see fetchAdminDrivers) —
    // this field is only ever derived from pin_setup_required.
    hasPinConfigured: !row.pin_setup_required,
    createdAt: row.created_at,
    zone: row.delivery_zone === 'centre' || row.delivery_zone === 'banlieue' ? row.delivery_zone : 'all',
  };
}

export async function fetchAdminDrivers(): Promise<AdminDriverSummary[]> {
  // Never select pin_hash, even though the "Admins can view driver
  // profiles" policy would technically allow it — the column simply isn't
  // requested, so it never reaches the browser.
  const { data, error } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, username, phone, is_suspended, pin_setup_required, created_at, delivery_zone')
    .eq('role', 'driver')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return (data as ProfileRow[]).map(mapDriver);
}

async function readFunctionError(error: unknown, fallback: string): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (typeof body?.error === 'string') return body.error;
    } catch {
      // fall through to the generic message below
    }
  }
  return fallback;
}

export interface CreateDriverInput {
  firstName: string;
  lastName: string;
  username: string;
  phone?: string;
}

export async function createAdminDriver(input: CreateDriverInput): Promise<{ id: string; username: string; firstName: string; lastName: string } | { error: string }> {
  const { data, error } = await supabase.functions.invoke<{ id: string; username: string; firstName: string; lastName: string }>(
    CREATE_DRIVER_FUNCTION_SLUG,
    { body: input },
  );
  if (error) return { error: await readFunctionError(error, 'Impossible de créer le livreur.') };
  if (!data) return { error: 'Impossible de créer le livreur.' };
  return { id: data.id, username: data.username, firstName: data.firstName, lastName: data.lastName };
}

export async function setAdminDriverSuspended(driverId: string, suspended: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_driver_status', { p_driver_id: driverId, p_suspended: suspended });
  return error ? { error: error.message } : {};
}

// Réinitialise le NIP d'un livreur : l'ancien NIP est invalidé et le livreur
// en choisit un nouveau (4 chiffres) à sa prochaine connexion avec son nom
// d'utilisateur. Réservé aux administrateurs (vérifié côté serveur).
export async function resetDriverPin(driverId: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_reset_driver_pin', { p_driver_id: driverId });
  return error ? { error: error.message } : {};
}

/** Zone de livraison d'un livreur (missions visibles selon l'adresse du client). */
export async function setAdminDriverZone(driverId: string, zone: DriverZone): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_driver_zone', { p_driver_id: driverId, p_zone: zone });
  return error ? { error: 'Zone non enregistrée. Réessayez.' } : {};
}

/** « Voir les montants » : prix et gain affichés au livreur sur chaque livraison ; null si la lecture échoue. */
export async function fetchDriverShowsAmounts(driverId: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('admin_driver_shows_amounts', { p_driver_id: driverId });
  return error ? null : data === true;
}

export async function setDriverShowsAmounts(driverId: string, show: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_driver_shows_amounts', { p_driver_id: driverId, p_show: show });
  return error ? { error: 'Réglage non enregistré. Réessayez.' } : {};
}

/** Solde des livreurs (un seul avec le détail si `driverId`) ; null si la lecture échoue. */
export async function fetchAdminDriverWallets(driverId?: string): Promise<AdminDriverWallet[] | null> {
  const { data, error } = await supabase.rpc('admin_driver_wallets', { p_driver_id: driverId ?? null });
  return error ? null : parseAdminDriverWallets(data);
}

export async function giveDriverBonus(driverId: string, amount: number, note: string, requestId: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_give_driver_bonus', { p_driver_id: driverId, p_amount: amount, p_note: note, p_request_id: requestId });
  return error ? { error: error.code === 'P0001' ? error.message : 'Prime non enregistrée. Réessayez.' } : {};
}

export async function cancelDriverBonus(id: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_cancel_driver_bonus', { p_id: id });
  return error ? { error: error.code === 'P0001' ? error.message : 'Annulation impossible. Réessayez.' } : {};
}

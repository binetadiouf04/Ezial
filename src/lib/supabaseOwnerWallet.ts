import { supabase } from './supabaseClient';
import { parseOwnerWallet, type OwnerProvider, type OwnerWallet } from './ownerWalletCore';

// « Mon solde » : tout passe par la base (docs/sql/mon-solde.sql), qui vérifie l'identité, le montant et la limite du jour.
const message = (e: { code?: string; message: string }) =>
  e.code === 'P0001' || e.code === '42501' ? e.message : 'Action impossible pour le moment. Réessayez.';

export async function fetchOwnerWallet(): Promise<{ wallet: OwnerWallet } | { error: string }> {
  const { data, error } = await supabase.rpc('admin_owner_wallet');
  const wallet = error ? null : parseOwnerWallet(data);
  if (wallet) return { wallet };
  return { error: error ? message(error) : 'Chargement impossible pour le moment. Réessayez.' };
}
/** Le numéro de réception n'est jamais envoyé par l'écran : il est fixé dans la base. */
export async function requestOwnerTransfer(provider: OwnerProvider, amount: number, requestId: string): Promise<string | null> {
  const { error } = await supabase.rpc('admin_owner_transfer', { p_provider: provider, p_amount: amount, p_request_id: requestId });
  return error ? message(error) : null;
}
export async function setOwnerRealBalance(provider: OwnerProvider, amount: number): Promise<string | null> {
  const { error } = await supabase.rpc('admin_owner_set_real_balance', { p_provider: provider, p_amount: amount });
  return error ? message(error) : null;
}
export async function resolveOwnerTransfer(id: string, received: boolean): Promise<string | null> {
  const { error } = await supabase.rpc('admin_owner_transfer_resolve', { p_id: id, p_received: received });
  return error ? message(error) : null;
}

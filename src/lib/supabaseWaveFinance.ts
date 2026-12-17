import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';
import { parseDriverWallet, type DriverWallet } from './driverWalletCore';

// Gains et retraits des livreurs, finances Wave de l'administration (docs/sql/wave-2-versements.sql).
// Tout passe par des fonctions de la base : identité, solde, réservation et numéro sont vérifiés côté serveur.
// Les erreurs P0001 sont déjà en français et affichées telles quelles. Aucune clé Wave n'existe côté navigateur.

type Res<T> = { data: T | null; error: string | null; missing?: boolean };

function fail<T>(error: { message?: string; code?: string } | null): Res<T> {
  if (isModuleMissing(error)) return { data: null, error: null, missing: true };
  return { data: null, error: error?.message || 'Action impossible pour le moment.' };
}

export async function fetchDriverWallet(): Promise<Res<DriverWallet>> {
  const { data, error } = await supabase.rpc('driver_wallet');
  if (error) return fail(error);
  return { data: parseDriverWallet(data), error: null };
}

export async function submitDriverPayoutPhone(phone: string, provider: 'wave' | 'orange_money' = 'wave'): Promise<Res<string>> {
  const { data, error } = await supabase.rpc('driver_submit_payout_method', { p_phone: phone, p_provider: provider });
  if (error) return fail(error);
  return { data: String(data), error: null };
}

/** requestId : généré une fois par demande à l'écran ; un double clic renvoie la même demande. */
export async function requestDriverWithdrawal(amount: number | null, all: boolean, requestId: string): Promise<Res<{ id: string; amount: number }>> {
  const { data, error } = await supabase.rpc('driver_request_withdrawal', { p_amount: all ? null : amount, p_all: all, p_request_id: requestId });
  if (error) return fail(error);
  const r = (data ?? {}) as { id?: string; amount?: number };
  return { data: { id: String(r.id ?? ''), amount: Number(r.amount ?? 0) }, error: null };
}

// ── Administration ─────────────────────────────────────────────────────────

export type WaveOpKind = 'seller' | 'supplier' | 'driver' | 'recovery';

export interface WaveOperation {
  kind: WaveOpKind;
  id: string;
  status: string;
  amount: number;
  fee: number | null;
  reference: string | null;
  waveId: string | null;
  beneficiary: string | null;
  error: string | null;
  blockReason: string | null;
  attempts: number;
  createdAt: string;
  completedAt: string | null;
}

export interface StatusTotals { [status: string]: { count: number; amount: number; fees?: number } }

export interface WaveFinance {
  switches: { collections: boolean; sellerPayouts: boolean; sellerPayoutsSince: string | null; driverWithdrawals: boolean;
    driverWithdrawalsSince: string | null; driverMin: number | null; driverMax: number | null; feesPaidBy: string } | null;
  supplierSwitches: { auto: boolean; wave: boolean; waveSince: string | null; atReady: boolean } | null;
  api: { ready: boolean; balance: number | null; checkedAt: string | null; error: string | null } | null;
  collections: { count: number; amount: number; fees: number };
  commissions: number;
  sellers: StatusTotals;
  suppliers: StatusTotals;
  drivers: StatusTotals;
  recoveries: { open: number; amount: number };
  pendingDriverMethods: number;
}

export interface PendingDriverMethod { id: string; phone: string; status: string; submittedAt: string; driver: string; current: string | null }

export async function fetchWaveFinance(from: string | null, to: string | null): Promise<Res<WaveFinance>> {
  const { data, error } = await supabase.rpc('admin_wave_finance', { p_from: from, p_to: to });
  if (error) return fail(error);
  return { data: data as WaveFinance, error: null };
}

export async function fetchWaveOperations(f: { kind: WaveOpKind | null; status: string | null; search: string; from: string | null; to: string | null }): Promise<Res<WaveOperation[]>> {
  const { data, error } = await supabase.rpc('admin_wave_operations', {
    p_kind: f.kind, p_status: f.status, p_search: f.search.trim() || null, p_from: f.from, p_to: f.to, p_limit: 200,
  });
  if (error) return fail(error);
  return { data: Array.isArray(data) ? data as WaveOperation[] : [], error: null };
}

export async function waveOperationAction(kind: WaveOpKind, id: string, action: 'recheck' | 'relaunch'): Promise<Res<string>> {
  const { data, error } = await supabase.rpc('admin_wave_payout_action', { p_kind: kind, p_id: id, p_action: action });
  return error ? fail(error) : { data: String(data), error: null };
}

export async function settleDriverWithdrawal(id: string, action: 'paid' | 'refused', reference: string | null, note: string | null): Promise<Res<string>> {
  const { data, error } = await supabase.rpc('admin_settle_driver_withdrawal', { p_id: id, p_action: action, p_reference: reference, p_note: note });
  return error ? fail(error) : { data: String(data), error: null };
}

export async function fetchPendingDriverMethods(): Promise<Res<PendingDriverMethod[]>> {
  const { data, error } = await supabase.rpc('admin_driver_payout_methods');
  if (error) return fail(error);
  return { data: Array.isArray(data) ? data as PendingDriverMethod[] : [], error: null };
}

export async function reviewDriverMethod(id: string, approve: boolean): Promise<Res<string>> {
  const { data, error } = await supabase.rpc('admin_review_driver_payout_method', { p_id: id, p_approve: approve, p_note: null });
  return error ? fail(error) : { data: String(data), error: null };
}

export async function requestPayoutReversal(recoveryId: string): Promise<Res<string>> {
  const { data, error } = await supabase.rpc('admin_request_payout_reversal', { p_recovery: recoveryId });
  return error ? fail(error) : { data: String(data), error: null };
}

export async function updatePayoutRecovery(recoveryId: string, status: 'recovered' | 'written_off' | 'open', note: string | null): Promise<Res<string>> {
  const { data, error } = await supabase.rpc('admin_update_payout_recovery', { p_recovery: recoveryId, p_status: status, p_note: note });
  return error ? fail(error) : { data: String(data), error: null };
}

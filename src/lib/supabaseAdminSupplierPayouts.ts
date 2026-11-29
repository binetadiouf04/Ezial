import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Versements aux fournisseurs d'Ezial Boutique, incidents et remboursements (RPC réservées aux administrateurs).
// La base impose l'accès et les règles ; les erreurs P0001 sont déjà en français et affichées telles quelles.

export type SupplierPayoutStatus = 'pending_authorization' | 'authorized' | 'processing' | 'uncertain' | 'paid' | 'failed' | 'cancelled';
export type SupplierPayoutProvider = 'orange_money' | 'wave' | 'manual';
export type SupplierPayoutMode = 'manual' | 'automatic';
export type ManualPayoutMethod = 'orange_money' | 'wave' | 'especes' | 'virement' | 'autre';
export type SupplierIncidentKind = 'unavailable_after_payment' | 'wrong_item' | 'defective' | 'late' | 'other';
export type SupplierRefundStatus = 'none' | 'to_refund' | 'refunded';

export interface SupplierPayoutEvent { event: string; at: string; detail: string | null }

export interface SupplierPayout {
  id: string;
  reference: string | null;
  amount: number;
  provider: SupplierPayoutProvider;
  status: SupplierPayoutStatus;
  mode: SupplierPayoutMode;
  created_at: string;
  authorized_at: string | null;
  sent_at: string | null;
  paid_at: string | null;
  provider_reference: string | null;
  manual_method: string | null;
  manual_reference: string | null;
  failure_reason: string | null;
  attempts: number;
  request_reference: string | null;
  supplier_name: string | null;
  order_id: string | null;
  recipient_phone: string | null;
  beneficiary_name: string | null;
  events: SupplierPayoutEvent[];
}

export interface SupplierPaymentSwitches {
  autoPaymentsEnabled: boolean;
  wavePayoutsEnabled: boolean;
  orangePayoutsEnabled: boolean;
}

export interface SupplierIncident {
  id: string;
  supplier_request_id: string | null;
  order_id: string | null;
  kind: SupplierIncidentKind | string;
  amount: number;
  refund_status: SupplierRefundStatus;
  refund_reference: string | null;
  note: string | null;
  status: string;
  created_at: string;
  request_reference: string | null;
  supplier_name: string | null;
}

function friendlyError(error: { code?: string; message?: string }, fallback: string): string {
  const m = error.message ?? '';
  // Messages métier levés par la base (RAISE EXCEPTION) : déjà en français, affichés tels quels.
  if (error.code === 'P0001' && m) return m;
  if (error.code === '42501' || /row-level security|Accès refusé|not authorized|forbidden/i.test(m)) return 'Accès refusé : réservé à l’administration.';
  if (isModuleMissing(error)) return 'Le module Versements aux fournisseurs n’est pas encore installé en production.';
  return `${fallback}${m ? ` (${m})` : ''}`;
}

export type SupplierPayoutsResult = { supported: false } | { supported: true; rows: SupplierPayout[]; error?: string };

export async function fetchSupplierPayouts(status: SupplierPayoutStatus | null = null): Promise<SupplierPayoutsResult> {
  const { data, error } = await supabase.rpc('admin_supplier_payouts', { p_status: status });
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, rows: [], error: friendlyError(error, 'Impossible de charger les versements.') };
  }
  const rows = ((data ?? []) as SupplierPayout[]).map((r) => ({
    ...r,
    amount: Number(r.amount),
    attempts: Number(r.attempts ?? 0),
    events: r.events ?? [],
  }));
  return { supported: true, rows };
}

async function callRpc(fn: string, args: Record<string, unknown>, fallback: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc(fn, args);
  return error ? { error: friendlyError(error, fallback) } : {};
}

export const authorizeSupplierPayout = (id: string) =>
  callRpc('admin_authorize_supplier_payout', { p_id: id }, 'Impossible d’autoriser le versement.');

export const recordManualSupplierPayout = (id: string, method: ManualPayoutMethod, reference: string) =>
  callRpc('admin_record_manual_supplier_payout', { p_id: id, p_method: method, p_reference: reference.trim() }, 'Impossible d’enregistrer le paiement manuel.');

export const cancelSupplierPayout = (id: string, reason: string) =>
  callRpc('admin_cancel_supplier_payout', { p_id: id, p_reason: reason.trim() }, 'Impossible d’annuler le versement.');

export const setSupplierPaymentSwitches = (auto: boolean, wave: boolean, orange: boolean) =>
  callRpc('admin_set_supplier_payment_switches', { p_auto: auto, p_wave: wave, p_orange: orange }, 'Impossible de modifier les interrupteurs de paiement.');

export async function createSupplierIncident(requestId: string, kind: SupplierIncidentKind, amount: number, note: string): Promise<{ id?: string; error?: string }> {
  const { data, error } = await supabase.rpc('admin_create_supplier_incident', { p_request_id: requestId, p_kind: kind, p_amount: amount, p_note: note.trim() });
  if (error) return { error: friendlyError(error, 'Impossible de créer l’incident.') };
  return { id: typeof data === 'string' ? data : undefined };
}

export const updateSupplierIncident = (id: string, refundStatus: SupplierRefundStatus, refundReference: string, resolve: boolean) =>
  callRpc('admin_update_supplier_incident', { p_id: id, p_refund_status: refundStatus, p_refund_reference: refundReference.trim() || null, p_resolve: resolve }, 'Impossible de mettre à jour l’incident.');

export async function fetchSupplierPaymentSwitches(): Promise<{ supported: boolean; switches?: SupplierPaymentSwitches; error?: string }> {
  const { data, error } = await supabase.from('supplier_automation_settings')
    .select('auto_payments_enabled, wave_payouts_enabled, orange_payouts_enabled')
    .maybeSingle();
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendlyError(error, 'Impossible de charger les interrupteurs de paiement.') };
  }
  if (!data) return { supported: true };
  const r = data as Record<string, unknown>;
  return {
    supported: true,
    switches: {
      autoPaymentsEnabled: Boolean(r.auto_payments_enabled),
      wavePayoutsEnabled: Boolean(r.wave_payouts_enabled),
      orangePayoutsEnabled: Boolean(r.orange_payouts_enabled),
    },
  };
}

export async function fetchSupplierIncidents(): Promise<{ rows: SupplierIncident[]; error?: string }> {
  const { data, error } = await supabase.from('supplier_incidents')
    .select('id, supplier_request_id, order_id, kind, amount, refund_status, refund_reference, note, status, created_at, supplier_requests(reference, supplier_name)')
    .order('created_at', { ascending: false });
  if (error) return { rows: [], error: friendlyError(error, 'Impossible de charger les incidents.') };
  type Rel = { reference?: string | null; supplier_name?: string | null };
  const rows = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r): SupplierIncident => {
    const rel = r.supplier_requests as Rel | Rel[] | null;
    const sr = Array.isArray(rel) ? rel[0] : rel;
    return {
      id: String(r.id),
      supplier_request_id: (r.supplier_request_id as string | null) ?? null,
      order_id: (r.order_id as string | null) ?? null,
      kind: String(r.kind),
      amount: Number(r.amount ?? 0),
      refund_status: (r.refund_status as SupplierRefundStatus) ?? 'none',
      refund_reference: (r.refund_reference as string | null) ?? null,
      note: (r.note as string | null) ?? null,
      status: String(r.status ?? ''),
      created_at: String(r.created_at),
      request_reference: sr?.reference ?? null,
      supplier_name: sr?.supplier_name ?? null,
    };
  });
  return { rows };
}

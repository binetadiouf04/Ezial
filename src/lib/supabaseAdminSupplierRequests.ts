import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Demandes de disponibilité aux fournisseurs d'Ezial Boutique (RPC réservées aux administrateurs connectés).
// La base impose l'accès ; cette interface n'est qu'un confort. Jamais utilisé côté client.

export type SupplierRequestStatus = 'to_send' | 'awaiting_reply' | 'confirmed' | 'unavailable' | 'needs_review' | 'no_reply' | 'cancelled';
export type SupplierContactMode = 'whatsapp' | 'manual';

export interface SupplierRequestLine { name: string; quantity: number; availability: string | null }
export interface SupplierRequestMessage { direction: string; kind: string; body: string | null; at: string; interpretation: string | null }

export interface SupplierRequest {
  id: string;
  reference: string | null;
  order_id: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  status: SupplierRequestStatus;
  first_sent_at: string | null;
  reminder_sent_at: string | null;
  last_reply_at: string | null;
  confirmed_at: string | null;
  slot_text: string | null;
  slot_start: string | null;
  contact_mode: SupplierContactMode | null;
  created_at: string;
  phone: string | null;
  lines: SupplierRequestLine[];
  messages: SupplierRequestMessage[];
}

export type SupplierAlertKind = 'supplier_no_reply' | 'supplier_ambiguous_reply' | 'supplier_unavailable' | 'supplier_unknown_sender' | 'supplier_send_failed';

export interface SupplierAlert {
  id: string;
  kind: SupplierAlertKind | string;
  requestId: string | null;
  orderId: string | null;
  payload: {
    supplierName?: string | null;
    phone?: string | null;
    reference?: string | null;
    firstSentAt?: string | null;
    reminderSentAt?: string | null;
    elapsedMinutes?: number | null;
    products?: { name: string; quantity: number }[];
    text?: string | null;
    error?: string | null;
  };
  createdAt: string;
}

export interface SupplierAutomationSettings {
  whatsappEnabled: boolean;
  remindersEnabled: boolean;
  providerReady: boolean;
  lastDispatchAt: string | null;
  lastDispatchError: string | null;
  autoPaymentsEnabled: boolean;
  wavePayoutsEnabled: boolean;
  orangePayoutsEnabled: boolean;
}

function friendlyError(error: { code?: string; message?: string }, fallback: string): string {
  const m = error.message ?? '';
  if (error.code === '42501' || /row-level security|Accès refusé|not authorized|forbidden/i.test(m)) return 'Accès refusé : réservé à l’administration.';
  if (isModuleMissing(error)) return 'Le module Demandes aux fournisseurs n’est pas encore installé en production.';
  return `${fallback}${m ? ` (${m})` : ''}`;
}

export type SupplierRequestsResult = { supported: false } | { supported: true; rows: SupplierRequest[]; error?: string };

export async function fetchSupplierRequests(status: SupplierRequestStatus | null = null): Promise<SupplierRequestsResult> {
  const { data, error } = await supabase.rpc('admin_supplier_requests', { p_status: status });
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, rows: [], error: friendlyError(error, 'Impossible de charger les demandes.') };
  }
  const rows = ((data ?? []) as SupplierRequest[]).map((r) => ({
    ...r,
    lines: (r.lines ?? []).map((l) => ({ ...l, quantity: Number(l.quantity) })),
    messages: r.messages ?? [],
  }));
  return { supported: true, rows };
}

export async function fetchOpenAlerts(): Promise<{ rows: SupplierAlert[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_open_alerts');
  if (error) return { rows: [], error: friendlyError(error, 'Impossible de charger les alertes.') };
  return { rows: ((data ?? []) as SupplierAlert[]).map((a) => ({ ...a, payload: a.payload ?? {} })) };
}

async function callRpc(fn: string, args: Record<string, unknown>, fallback: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc(fn, args);
  return error ? { error: friendlyError(error, fallback) } : {};
}

export const markSupplierRequestContacted = (requestId: string) =>
  callRpc('admin_supplier_request_mark_contacted', { p_request_id: requestId }, 'Impossible d’enregistrer le contact.');

export const confirmSupplierRequest = (requestId: string, slotText: string, slotStart: string | null) =>
  callRpc('admin_supplier_request_confirm', { p_request_id: requestId, p_slot_text: slotText.trim(), p_slot_start: slotStart }, 'Impossible de confirmer la disponibilité.');

export const markSupplierRequestUnavailable = (requestId: string) =>
  callRpc('admin_supplier_request_unavailable', { p_request_id: requestId }, 'Impossible de marquer le produit indisponible.');

export const resolveSupplierAlert = (alertId: string) =>
  callRpc('admin_resolve_alert', { p_alert_id: alertId }, 'Impossible de marquer l’alerte comme traitée.');

export const setSupplierAutomation = (whatsapp: boolean, reminders: boolean) =>
  callRpc('admin_set_supplier_automation', { p_whatsapp: whatsapp, p_reminders: reminders }, 'Impossible de modifier les interrupteurs.');

export async function fetchSupplierAutomation(): Promise<{ supported: boolean; settings?: SupplierAutomationSettings; error?: string }> {
  const { data, error } = await supabase.from('supplier_automation_settings')
    .select('whatsapp_enabled, reminders_enabled, provider_ready, last_dispatch_at, last_dispatch_error, auto_payments_enabled, wave_payouts_enabled, orange_payouts_enabled')
    .maybeSingle();
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendlyError(error, 'Impossible de charger les interrupteurs.') };
  }
  if (!data) return { supported: true };
  const r = data as Record<string, unknown>;
  return {
    supported: true,
    settings: {
      whatsappEnabled: Boolean(r.whatsapp_enabled),
      remindersEnabled: Boolean(r.reminders_enabled),
      providerReady: Boolean(r.provider_ready),
      lastDispatchAt: typeof r.last_dispatch_at === 'string' ? r.last_dispatch_at : null,
      lastDispatchError: typeof r.last_dispatch_error === 'string' && r.last_dispatch_error ? r.last_dispatch_error : null,
      autoPaymentsEnabled: Boolean(r.auto_payments_enabled),
      wavePayoutsEnabled: Boolean(r.wave_payouts_enabled),
      orangePayoutsEnabled: Boolean(r.orange_payouts_enabled),
    },
  };
}

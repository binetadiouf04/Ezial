import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Remboursements clients : une seule file (réclamation approuvée ou annulation d'une part payée par la boutique).
// RPC réservées aux administrateurs ; la base impose l'accès et les règles, les erreurs P0001 sont déjà en français.

export type CustomerRefundSource = 'claim' | 'shop_cancellation' | 'manual';
export type CustomerRefundProvider = 'orange_money' | 'wave' | 'manual';
export type CustomerRefundStatus = 'pending_authorization' | 'authorized' | 'processing' | 'uncertain' | 'paid' | 'failed' | 'cancelled';
export type ManualRefundMethod = 'orange_money' | 'wave' | 'especes' | 'virement' | 'autre' | 'carte_bictorys';

export interface CustomerRefundEvent { event: string; at: string; detail: string | null }

export interface CustomerRefund {
  id: string;
  reference: string | null;
  source: CustomerRefundSource;
  amount: number;
  provider: CustomerRefundProvider;
  status: CustomerRefundStatus;
  mode: string;
  recipient_phone: string | null;
  created_at: string;
  authorized_at: string | null;
  sent_at: string | null;
  paid_at: string | null;
  provider_reference: string | null;
  manual_method: string | null;
  manual_reference: string | null;
  failure_reason: string | null;
  attempts: number;
  order_number: string | null;
  customer_name: string | null;
  order_phone: string | null;
  payment_method: string | null;
  events: CustomerRefundEvent[];
}

export interface RefundSettings {
  autoEnabled: boolean;
  orangeEnabled: boolean;
  waveEnabled: boolean;
  maxAutoFcfa: number;
}

function friendlyError(error: { code?: string; message?: string }, fallback: string): string {
  const m = error.message ?? '';
  if (error.code === 'P0001' && m) return m;
  if (error.code === '42501' || /row-level security|Accès refusé|not authorized|forbidden/i.test(m)) return 'Accès refusé : réservé à l’administration.';
  if (isModuleMissing(error)) return 'Le module Remboursements n’est pas encore installé en production.';
  return `${fallback}${m ? ` (${m})` : ''}`;
}

export type CustomerRefundsResult = { supported: false } | { supported: true; rows: CustomerRefund[]; error?: string };

export async function fetchCustomerRefunds(status: CustomerRefundStatus | null = null): Promise<CustomerRefundsResult> {
  const { data, error } = await supabase.rpc('admin_customer_refunds', { p_status: status });
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, rows: [], error: friendlyError(error, 'Impossible de charger les remboursements.') };
  }
  const rows = ((data ?? []) as CustomerRefund[]).map((r) => ({ ...r, amount: Number(r.amount), attempts: Number(r.attempts ?? 0), events: r.events ?? [] }));
  return { supported: true, rows };
}

async function callRpc(fn: string, args: Record<string, unknown>, fallback: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc(fn, args);
  return error ? { error: friendlyError(error, fallback) } : {};
}

export const setRefundRecipient = (id: string, phone: string) =>
  callRpc('admin_set_refund_recipient', { p_id: id, p_phone: phone.trim() }, 'Impossible de corriger le numéro.');

export const authorizeCustomerRefund = (id: string) =>
  callRpc('admin_authorize_customer_refund', { p_id: id }, 'Impossible d’autoriser le remboursement.');

export const recordManualRefund = (id: string, method: ManualRefundMethod, reference: string) =>
  callRpc('admin_record_manual_refund', { p_id: id, p_method: method, p_reference: reference.trim() }, 'Impossible d’enregistrer le remboursement.');

export const cancelCustomerRefund = (id: string, reason: string) =>
  callRpc('admin_cancel_customer_refund', { p_id: id, p_reason: reason.trim() }, 'Impossible d’annuler le remboursement.');

export const setRefundSwitches = (auto: boolean, orange: boolean, wave: boolean, maxAutoFcfa: number) =>
  callRpc('admin_set_refund_switches', { p_auto: auto, p_orange: orange, p_wave: wave, p_max: Math.max(0, Math.round(maxAutoFcfa)) }, 'Impossible de modifier les réglages.');

export async function fetchRefundSettings(): Promise<{ supported: boolean; settings?: RefundSettings; error?: string }> {
  const { data, error } = await supabase.from('refund_settings')
    .select('auto_enabled, orange_enabled, wave_enabled, max_auto_fcfa')
    .maybeSingle();
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendlyError(error, 'Impossible de charger les réglages.') };
  }
  if (!data) return { supported: true };
  const r = data as Record<string, unknown>;
  return {
    supported: true,
    settings: { autoEnabled: Boolean(r.auto_enabled), orangeEnabled: Boolean(r.orange_enabled), waveEnabled: Boolean(r.wave_enabled), maxAutoFcfa: Number(r.max_auto_fcfa ?? 0) },
  };
}

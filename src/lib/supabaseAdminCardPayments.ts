import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Ezial Admin — paiement par carte bancaire (Bictorys) : état de l'API, interrupteur, frais configurables,
// suivi des transactions, remboursement par l'API (si activée). Fonctions SQL réservées aux administrateurs
// (docs/sql/paiement-carte-bictorys.sql) ; la base impose les droits et les règles.

export interface CardTransactionRow {
  id: string;
  orderId: string;
  orderNumber: string | null;
  amount: number;
  status: string;
  verifiedStatus: string | null;
  bictorysId: string | null;
  fee: number | null;
  failureReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
}

export interface CardOverview {
  enabled: boolean;
  feePercent: number | null;
  feeFixed: number | null;
  apiConfigured: boolean;
  apiReady: boolean;
  apiEnvironment: 'test' | 'live' | null;
  apiRefund: boolean;
  apiError: string | null;
  apiCheckedAt: string | null;
  stats: { confirmedCount: number; confirmedAmount: number; pendingCount: number; failedCount: number; actualFees: number };
  transactions: CardTransactionRow[];
  /** Fonds carte : encaissés chez Bictorys, JAMAIS de la trésorerie disponible avant reversement (available toujours 0). */
  funds: { collected: number; fees: number; feesEstimatedCount: number; settled: number; pendingSettlement: number } | null;
  settlements: { id: string; amount: number; receivedOn: string; reference: string }[];
}

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : num(v));

function friendly(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code === 'P0001' && error.message) return error.message;
  return fallback;
}

/** Frais Bictorys ESTIMÉS d'un montant (pourcentage + fixe), arrondis au franc supérieur ; null si aucun tarif saisi. */
export function estimateCardFee(amount: number, percent: number | null, fixed: number | null): number | null {
  if (percent === null && fixed === null) return null;
  return Math.ceil((amount * (percent ?? 0)) / 100) + (fixed ?? 0);
}

export async function fetchCardOverview(): Promise<{ supported: false } | { supported: true; overview?: CardOverview; error?: string }> {
  const { data, error } = await supabase.rpc('admin_card_payment_overview');
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, error: friendly(error, 'Impossible de charger le paiement par carte.') };
  }
  const v = (data ?? {}) as Record<string, unknown>;
  const s = (v.stats ?? {}) as Record<string, unknown>;
  return {
    supported: true,
    overview: {
      enabled: v.enabled === true,
      feePercent: numOrNull(v.feePercent),
      feeFixed: numOrNull(v.feeFixed),
      apiConfigured: v.apiConfigured === true,
      apiReady: v.apiReady === true,
      apiEnvironment: v.apiEnvironment === 'test' || v.apiEnvironment === 'live' ? v.apiEnvironment : null,
      apiRefund: v.apiRefund === true,
      apiError: typeof v.apiError === 'string' ? v.apiError : null,
      apiCheckedAt: typeof v.apiCheckedAt === 'string' ? v.apiCheckedAt : null,
      stats: { confirmedCount: num(s.confirmedCount), confirmedAmount: num(s.confirmedAmount), pendingCount: num(s.pendingCount), failedCount: num(s.failedCount), actualFees: num(s.actualFees) },
      funds: v.funds && typeof v.funds === 'object' ? (() => {
        const f = v.funds as Record<string, unknown>;
        return { collected: num(f.collected), fees: num(f.fees), feesEstimatedCount: num(f.feesEstimatedCount), settled: num(f.settled), pendingSettlement: num(f.pendingSettlement) };
      })() : null,
      settlements: ((v.settlements ?? []) as Record<string, unknown>[]).map((x) => ({ id: String(x.id), amount: num(x.amount), receivedOn: String(x.receivedOn), reference: String(x.reference) })),
      transactions: ((v.transactions ?? []) as Record<string, unknown>[]).map((t) => ({
        id: String(t.id), orderId: String(t.orderId), orderNumber: (t.orderNumber as string | null) ?? null, amount: num(t.amount),
        status: String(t.status), verifiedStatus: (t.verifiedStatus as string | null) ?? null, bictorysId: (t.bictorysId as string | null) ?? null,
        fee: numOrNull(t.fee), failureReason: (t.failureReason as string | null) ?? null, createdAt: String(t.createdAt), confirmedAt: (t.confirmedAt as string | null) ?? null,
      })),
    },
  };
}

export async function setCardEnabled(enabled: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_card_payment', { p_enabled: enabled });
  return error ? { error: friendly(error, 'Impossible de modifier l’interrupteur.') } : {};
}

/** Reversement Bictorys REÇU sur le compte d'Ezial (montant net, date, référence du virement). */
export async function recordCardSettlement(amount: number, receivedOn: string, reference: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_record_card_settlement', { p_amount: amount, p_received_on: receivedOn, p_reference: reference.trim() });
  return error ? { error: friendly(error, 'Impossible d’enregistrer le reversement.') } : {};
}

export async function setCardFees(percent: number | null, fixed: number | null): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_card_fees', { p_percent: percent, p_fixed: fixed });
  return error ? { error: friendly(error, 'Impossible d’enregistrer les frais.') } : {};
}

/** Remboursement TOTAL par l'API Bictorys (fonction Edge card-payments, route /refund) ; refusé tant que l'API n'est pas activée. */
export async function refundCardViaApi(refundId: string): Promise<{ error?: string; info?: string }> {
  const { data, error } = await supabase.functions.invoke('card-payments/refund', { body: { refundId } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const body = await error.context.json();
        if (typeof body?.error === 'string') return { error: body.error };
      } catch { /* réponse illisible */ }
    }
    return { error: 'Le remboursement par carte n’a pas pu être lancé.' };
  }
  if (data?.ok) return {};
  return { info: typeof data?.error === 'string' ? data.error : 'Résultat incertain : vérifiez sur le dashboard Bictorys.' };
}

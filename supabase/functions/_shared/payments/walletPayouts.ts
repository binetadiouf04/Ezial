// Retraits des livreurs (Wave) et reversements demandés par l'administration : logique SANS réseau ni base (accès injectés).
// Règles (argent réel) :
//   * jamais d'envoi sans adaptateur « prêt » ; la base revérifie interrupteur, solde réservé, numéro validé avant de réserver ;
//   * une exception, un délai ou une réponse illisible pendant l'envoi = INCERTAIN : la réservation reste, jamais de nouvel envoi
//     avant vérification ; « introuvable » chez Wave = rejeu avec la MÊME clé (Wave garantit l'absence de double transfert) ;
//   * « accepté » n'est pas « payé » : seul le statut lu chez Wave le confirme ;
//   * aucun numéro complet ni secret dans les journaux.
import type { DisbursementAdapter, PayoutResult, PayoutStatusResult } from './core.ts';

export type WithdrawalOutcome = 'succeeded' | 'failed' | 'unknown' | 'retry';

export interface WithdrawalRow {
  id: string;
  amount: number;
  recipient_phone: string;
  idempotency_key: string;
  provider_reference: string | null;
  status: string;
}

export interface WithdrawalDb {
  /** driver_withdrawals_to_reconcile */
  toReconcile(limit: number): Promise<WithdrawalRow[]>;
  /** driver_withdrawals_claim (interrupteur, verrou SKIP LOCKED, numéro validé) */
  claim(limit: number): Promise<WithdrawalRow[]>;
  /** driver_withdrawal_record_result */
  record(id: string, outcome: WithdrawalOutcome, providerReference: string | null, error: string | null, fee: number | null): Promise<string>;
}

export interface ReversalRow { id: string; provider_reference: string }
export interface ReversalDb {
  /** payout_recoveries_to_reverse */
  toReverse(limit: number): Promise<ReversalRow[]>;
  /** payout_recovery_record_reversal */
  recordReversal(id: string, outcome: 'reversed' | 'failed' | 'uncertain', error: string | null): Promise<string>;
}

export interface WithdrawalSummary { ready: boolean; reconciled: number; claimed: number; succeeded: number; failed: number; unknown: number; retried: number; reason?: string }

const clip = (t: string) => t.replace(/\d{7,}/g, (m) => m.slice(0, 3) + '•••' + m.slice(-2)).slice(0, 300);

async function applyStatus(db: WithdrawalDb, adapter: DisbursementAdapter, row: WithdrawalRow, st: PayoutStatusResult, s: WithdrawalSummary): Promise<boolean> {
  if ('error' in st) return false;
  const ref = st.providerReference ?? row.provider_reference;
  if (st.status === 'succeeded') { await db.record(row.id, 'succeeded', ref, null, st.fee ?? null); s.succeeded++; return true; }
  if (st.status === 'failed') { await db.record(row.id, 'failed', ref, `Échec confirmé par Wave${st.code ? ` (${st.code})` : ''}.`, null); s.failed++; return true; }
  if (st.status === 'not_found' && adapter.idempotentRetry && row.status !== 'requested') {
    await db.record(row.id, 'retry', null, 'Introuvable chez Wave : nouvel envoi avec la même clé.', null); s.retried++; return true;
  }
  if (st.status === 'reversed') { await db.record(row.id, 'unknown', ref, 'Retrait reversé chez Wave : vérification manuelle.', null); }
  return false;
}

export async function runDriverWithdrawals(db: WithdrawalDb, adapter: DisbursementAdapter, opts: { limit?: number; reason?: string } = {}): Promise<WithdrawalSummary> {
  const s: WithdrawalSummary = { ready: adapter.status().ready, reconciled: 0, claimed: 0, succeeded: 0, failed: 0, unknown: 0, retried: 0 };
  if (!s.ready) { s.reason = adapter.status().reason ?? 'Versements non prêts.'; return s; }

  // 1. Rapprochement d'abord : jamais de nouvel envoi tant qu'un retrait est incertain.
  for (const row of await db.toReconcile(20)) {
    try {
      const st = await adapter.getPayoutStatus({ providerReference: row.provider_reference, idempotencyKey: row.idempotency_key });
      if (await applyStatus(db, adapter, row, st, s)) s.reconciled++;
      else s.unknown++;
    } catch { s.unknown++; }
  }

  // 2. Envoi des retraits réservés.
  const batch = await db.claim(opts.limit ?? 10);
  s.claimed = batch.length;
  for (const row of batch) {
    let sent: PayoutResult;
    try {
      sent = await adapter.sendPayout({ payoutId: row.id, idempotencyKey: row.idempotency_key, amount: row.amount, currency: 'XOF', recipientPhone: row.recipient_phone, reason: opts.reason ?? 'Retrait livreur Ezial' });
    } catch (err) {
      sent = { outcome: 'uncertain', error: err instanceof Error ? err.message : String(err) };
    }
    if (sent.outcome === 'accepted') {
      await db.record(row.id, 'unknown', sent.providerReference, null, sent.fee ?? null);
      try {
        const st = await adapter.getPayoutStatus({ providerReference: sent.providerReference, idempotencyKey: row.idempotency_key });
        if (!(await applyStatus(db, adapter, { ...row, status: 'unknown', provider_reference: sent.providerReference }, st, s))) s.unknown++;
      } catch { s.unknown++; }
    } else if (sent.outcome === 'rejected') {
      await db.record(row.id, 'failed', sent.providerReference ?? null, clip(sent.error), null); s.failed++;
    } else if (sent.outcome === 'uncertain') {
      await db.record(row.id, 'unknown', sent.providerReference ?? null, clip(sent.error), null); s.unknown++;
    } else {
      await db.record(row.id, 'retry', null, clip(sent.error), null); s.retried++;
    }
  }
  return s;
}

export async function runReversals(db: ReversalDb, adapter: DisbursementAdapter, limit = 5): Promise<{ reversed: number; failed: number; uncertain: number }> {
  const out = { reversed: 0, failed: 0, uncertain: 0 };
  if (!adapter.status().ready || !adapter.reversePayout) return out;
  for (const row of await db.toReverse(limit)) {
    let r;
    try { r = await adapter.reversePayout(row.provider_reference); } catch (err) { r = { outcome: 'uncertain' as const, error: err instanceof Error ? err.message : String(err) }; }
    await db.recordReversal(row.id, r.outcome, r.outcome === 'reversed' ? null : clip(r.error));
    out[r.outcome]++;
  }
  return out;
}

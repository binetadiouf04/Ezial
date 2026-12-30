// Versements aux fournisseurs : logique d'envoi et de rapprochement, SANS réseau ni base ici (adaptateurs et accès injectés).
// Règles : jamais d'envoi sans adaptateur « prêt » ; une exception ou un délai pendant l'envoi = résultat INCERTAIN (jamais renvoyé) ;
// « accepté » n'est pas « payé » (seule la confirmation du fournisseur de paiement fait passer à payé) ; aucun numéro dans les journaux.
import type { DisbursementAdapter, PayoutResult } from './payments/core.ts';

export interface SupplierPayoutRow { id: string; provider: 'orange_money' | 'wave' | 'manual'; amount: number; recipient_phone: string | null; idempotency_key: string; provider_reference?: string | null }

export interface SupplierPayoutDb {
  claim(providers: string[], limit: number): Promise<SupplierPayoutRow[]>;
  complete(id: string, outcome: 'accepted' | 'rejected' | 'uncertain' | 'retryable_before_send', providerReference: string | null, error: string | null): Promise<string>;
  toReconcile(limit: number): Promise<SupplierPayoutRow[]>;
  resolve(id: string, status: 'succeeded' | 'failed' | 'pending' | 'not_found', providerReference: string | null): Promise<string>;
  recordReady(ready: boolean, error: string | null): Promise<void>;
}

export interface SupplierPayoutSummary { sent: number; rejected: number; uncertain: number; retried: number; reconciled: number; providersReady: string[]; error?: string }

export async function runSupplierPayouts(
  db: SupplierPayoutDb,
  adapters: Record<'orange_money' | 'wave', DisbursementAdapter>,
  opts: { limit?: number; reason?: string } = {},
): Promise<SupplierPayoutSummary> {
  const summary: SupplierPayoutSummary = { sent: 0, rejected: 0, uncertain: 0, retried: 0, reconciled: 0, providersReady: [] };
  for (const p of ['orange_money', 'wave'] as const) if (adapters[p].status().ready) summary.providersReady.push(p);
  await db.recordReady(summary.providersReady.length > 0, summary.providersReady.length > 0 ? null : 'Aucun fournisseur de paiement prêt : aucun envoi.');

  // 1. Rapprochement des versements acceptés ou incertains (jamais de renvoi).
  if (summary.providersReady.length > 0) {
    for (const row of await db.toReconcile(20)) {
      if (row.provider === 'manual') continue;
      const adapter = adapters[row.provider];
      if (!adapter.status().ready) continue;
      try {
        const st = await adapter.getPayoutStatus({ providerReference: row.provider_reference ?? null, idempotencyKey: row.idempotency_key });
        if ('error' in st) continue;
        if (st.status === 'succeeded' || st.status === 'failed') {
          await db.resolve(row.id, st.status, st.providerReference ?? null);
          summary.reconciled++;
        }
      } catch { /* rien ne change : on réessaiera au prochain passage */ }
    }
  }

  // 2. Envoi des versements AUTORISÉS (la base revérifie les interrupteurs avant de réserver).
  if (summary.providersReady.length === 0) return summary;
  for (const row of await db.claim(summary.providersReady, opts.limit ?? 5)) {
    if (row.provider === 'manual' || !row.recipient_phone) {
      await db.complete(row.id, 'rejected', null, 'Bénéficiaire manquant.'); summary.rejected++; continue;
    }
    let result: PayoutResult;
    try {
      result = await adapters[row.provider].sendPayout({ payoutId: row.id, idempotencyKey: row.idempotency_key, amount: row.amount, currency: 'XOF', recipientPhone: row.recipient_phone, reason: opts.reason ?? 'Paiement fournisseur Ezial' });
    } catch {
      // L'argent a pu partir : on ne sait pas. Jamais de renvoi automatique.
      result = { outcome: 'uncertain', error: 'Exception pendant l\'envoi.' };
    }
    if (result.outcome === 'accepted') { await db.complete(row.id, 'accepted', result.providerReference, null); summary.sent++; }
    else if (result.outcome === 'rejected') { await db.complete(row.id, 'rejected', null, result.error); summary.rejected++; }
    else if (result.outcome === 'retryable_before_send') { await db.complete(row.id, 'retryable_before_send', null, result.error); summary.retried++; }
    else { await db.complete(row.id, 'uncertain', null, result.error); summary.uncertain++; }
  }
  return summary;
}

// Accès base du paiement carte (clé serveur uniquement) : fonctions SQL réservées à service_role
// (docs/sql/paiement-carte-bictorys.sql). Utilisé par la fonction Edge card-payments (routes /initiate, /webhook,
// /reconcile). Aucune écriture directe dans les tables de paiement, sauf via ces fonctions.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { UserFacingError } from './core.ts';
import type { CardDb, CardEventInput, CardTransactionRow, CardVerificationInput } from './card.ts';

type Client = SupabaseClient;

function rpcError(error: { code?: string; message: string }): Error {
  return error.code === 'P0001' ? new UserFacingError(error.message) : new Error(error.message);
}

export function cardDb(admin: Client): CardDb {
  return {
    async createTransaction(orderId: string, userId: string) {
      const { data, error } = await admin.rpc('payments_create_card_transaction', { p_order_id: orderId, p_user_id: userId });
      if (error) throw rpcError(error);
      return data as CardTransactionRow;
    },
    async orderInfo(orderId: string) {
      const { data, error } = await admin.from('orders').select('order_number, first_name, last_name, phone, email, payment_deadline').eq('id', orderId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ?? null;
    },
    async setPending(transactionId: string, bictorysId: string, checkoutUrl: string, expiresAt: string | null) {
      const { error } = await admin.rpc('payments_set_pending', { p_transaction_id: transactionId, p_provider_reference: bictorysId, p_checkout_url: checkoutUrl, p_expires_at: expiresAt });
      if (error) throw new Error(error.message);
    },
    async fail(transactionId: string, status: 'failed' | 'cancelled' | 'expired', reason: string) {
      const { data, error } = await admin.rpc('payments_fail', { p_transaction_id: transactionId, p_status: status, p_reason: reason });
      if (error) throw new Error(error.message);
      return data as string;
    },
    async recordEvent(e: CardEventInput) {
      const { data, error } = await admin.rpc('payments_record_event', {
        p_provider: 'card', p_capability: 'collection', p_provider_event_id: e.providerEventId, p_event_type: e.eventType,
        p_provider_reference: e.providerReference, p_reported_status: e.reportedStatus, p_reported_amount: e.reportedAmount, p_signature_valid: true,
      });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as { new?: boolean; id?: string | null; processed?: boolean };
      return { new: !!r.new, id: r.id ?? null, processed: r.processed !== false };
    },
    async markEventProcessed(eventId: string, result: string) {
      const { error } = await admin.rpc('payments_mark_event_processed', { p_event_id: eventId, p_result: result.slice(0, 200) });
      if (error) throw new Error(error.message);
    },
    async findTransaction(transactionId: string) {
      const { data, error } = await admin.from('payment_transactions')
        .select('id, order_id, status, amount, provider_reference, checkout_url, expires_at')
        .eq('id', transactionId).eq('provider', 'card').maybeSingle();
      if (error) throw new Error(error.message);
      return (data as CardTransactionRow | null) ?? null;
    },
    async recordVerification(v: CardVerificationInput) {
      const { data, error } = await admin.rpc('payments_record_card_verification', {
        p_transaction_id: v.transactionId, p_status: v.status, p_amount: v.amount, p_currency: v.currency,
        p_bictorys_id: v.bictorysId, p_merchant_fees: v.merchantFees, p_source: v.source,
      });
      if (error) throw new Error(error.message);
      return data as string;
    },
    async candidates(limit: number) {
      const { data, error } = await admin.rpc('payments_card_candidates', { p_limit: limit });
      if (error) throw new Error(error.message);
      return (data ?? []) as { transaction_id: string; reference: string }[];
    },
    async recordApiStatus(configured: boolean, ready: boolean, environment: string | null, refundApi: boolean, err: string | null) {
      const { error } = await admin.rpc('card_payments_record_api_status', { p_configured: configured, p_ready: ready, p_environment: environment, p_refund: refundApi, p_error: err });
      if (error) throw new Error(error.message);
    },
  };
}

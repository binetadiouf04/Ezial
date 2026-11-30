// Ezial — orchestration du paiement par CARTE BANCAIRE (via Bictorys, voir ./bictorys.ts).
//
// Indépendant des chemins Wave / Orange Money (./core.ts), qui ne sont pas modifiés. Les règles de
// confirmation de commande restent celles de la base : la confirmation passe TOUJOURS par
// payments_confirm (contrôle du montant, détection du double paiement, commande annulée), appelée par
// payments_record_card_verification (docs/sql/paiement-carte-bictorys.sql).
//
// Trois points d'entrée :
//   * initiateCardPayment   — card-payments/initiate (client connecté) ;
//   * handleCardWebhook     — card-payments/webhook (Bictorys) ;
//   * reconcileCardPayments — card-payments/reconcile (tâche planifiée).
// TypeScript pur, base et API injectées (tests : bictorys.test.ts).
import type { BictorysCard, CardStatus } from './bictorys.ts';
import { fillUrl, isUuid, redactPhones, UserFacingError } from './core.ts';

type Log = (line: string) => void;
const defaultLog: Log = (line) => console.log(line);

export const CARD_NOT_AVAILABLE = 'Le paiement par carte bancaire n’est pas disponible pour le moment. Choisissez Wave ou Orange Money.';

export interface CardTransactionRow {
  id: string;
  order_id: string;
  status: string;
  amount: number;
  provider_reference: string | null;
  checkout_url: string | null;
  expires_at: string | null;
}

export interface CardOrderInfo {
  order_number: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  payment_deadline: string | null;
}

export interface CardEventInput {
  providerEventId: string;
  eventType: string | null;
  providerReference: string;
  reportedStatus: string | null;
  reportedAmount: number | null;
}

export interface CardVerificationInput {
  transactionId: string;
  status: CardStatus;
  amount: number | null;
  currency: string | null;
  bictorysId: string | null;
  merchantFees: number | null;
  source: 'webhook' | 'reconcile';
}

export interface CardCandidate {
  transaction_id: string;
  reference: string;
}

export interface CardDb {
  /** payments_create_card_transaction : montant relu en base, propriétaire vérifié, interrupteur vérifié. */
  createTransaction(orderId: string, userId: string): Promise<CardTransactionRow>;
  orderInfo(orderId: string): Promise<CardOrderInfo | null>;
  setPending(transactionId: string, bictorysId: string, checkoutUrl: string, expiresAt: string | null): Promise<void>;
  fail(transactionId: string, status: 'failed' | 'cancelled' | 'expired', reason: string): Promise<string>;
  recordEvent(input: CardEventInput): Promise<{ new: boolean; id: string | null; processed: boolean }>;
  markEventProcessed(eventId: string, result: string): Promise<void>;
  findTransaction(transactionId: string): Promise<CardTransactionRow | null>;
  recordVerification(input: CardVerificationInput): Promise<string>;
  candidates(limit: number): Promise<CardCandidate[]>;
  recordApiStatus(configured: boolean, ready: boolean, environment: string | null, refundApi: boolean, error: string | null): Promise<void>;
}

function errText(err: unknown): string {
  return redactPhones(err instanceof Error ? err.message : String(err)).slice(0, 300);
}

// ── a. Lancement ──────────────────────────────────────────────────────────

export type CardInitiateResult =
  | { ok: true; checkoutUrl: string; transactionId: string; reused: boolean }
  | { ok: false; code: 'not_available' | 'invalid_request' | 'refused' | 'provider_error' | 'internal_error'; message: string };

export async function initiateCardPayment(
  db: CardDb,
  api: BictorysCard,
  input: { orderId: string; userId: string; returnUrl: string; cancelUrl: string },
  opts: { log?: Log; now?: () => number } = {},
): Promise<CardInitiateResult> {
  const log = opts.log ?? defaultLog;
  const now = opts.now ?? Date.now;
  const readiness = api.status();
  if (!readiness.ready) {
    log(`[carte] paiement carte non prêt : ${readiness.reason ?? 'non configuré'}`);
    return { ok: false, code: 'not_available', message: CARD_NOT_AVAILABLE };
  }
  if (!/^https:\/\//.test(input.returnUrl) || !/^https:\/\//.test(input.cancelUrl)) {
    return { ok: false, code: 'not_available', message: CARD_NOT_AVAILABLE };
  }
  if (!isUuid(input.orderId) || !isUuid(input.userId)) {
    return { ok: false, code: 'invalid_request', message: 'Demande de paiement invalide.' };
  }

  let tx: CardTransactionRow;
  try {
    tx = await db.createTransaction(input.orderId, input.userId);
  } catch (err) {
    if (err instanceof UserFacingError) return { ok: false, code: 'refused', message: err.message };
    log(`[carte] création de tentative impossible : ${errText(err)}`);
    return { ok: false, code: 'internal_error', message: 'Le paiement n’a pas pu être lancé. Réessayez dans un instant.' };
  }

  // Page Bictorys déjà ouverte et encore valable : réutilisée (jamais deux paiements ouverts en parallèle).
  if (tx.status === 'pending' && tx.checkout_url && tx.provider_reference && (!tx.expires_at || Date.parse(tx.expires_at) > now())) {
    return { ok: true, checkoutUrl: tx.checkout_url, transactionId: tx.id, reused: true };
  }

  try {
    const info = await db.orderInfo(tx.order_id);
    const orderNumber = info?.order_number ?? tx.order_id;
    if (info?.payment_deadline && Date.parse(info.payment_deadline) - now() < 60_000) {
      await db.fail(tx.id, 'expired', 'délai de paiement dépassé avant l’ouverture de la page');
      return { ok: false, code: 'refused', message: 'Le délai de paiement est dépassé.' };
    }
    const charge = await api.createCharge({
      paymentReference: tx.id,
      amount: tx.amount,
      successRedirectUrl: fillUrl(input.returnUrl, orderNumber, tx.id),
      errorRedirectUrl: fillUrl(input.cancelUrl, orderNumber, tx.id),
      customer: {
        name: [info?.first_name, info?.last_name].filter(Boolean).join(' '),
        phone: info?.phone ?? null,
        email: info?.email ?? null,
      },
    });
    if (!charge.ok) {
      // Chaque essai a sa propre tentative : celle-ci est close. Si Bictorys avait quand même créé le paiement
      // (réponse perdue), son webhook retrouvera la tentative et payments_confirm le traitera normalement.
      await db.fail(tx.id, 'failed', charge.error);
      log(`[carte] ${tx.id} : page Bictorys refusée (${charge.error})`);
      return { ok: false, code: 'provider_error', message: 'La page de paiement par carte n’a pas pu s’ouvrir. Réessayez dans un instant ou choisissez un autre moyen de paiement.' };
    }
    await db.setPending(tx.id, charge.transactionId, charge.checkoutUrl, info?.payment_deadline ?? null);
    log(`[carte] ${tx.id} : page Bictorys créée (${tx.amount} FCFA)`);
    return { ok: true, checkoutUrl: charge.checkoutUrl, transactionId: tx.id, reused: false };
  } catch (err) {
    log(`[carte] ${tx.id} : erreur pendant le lancement : ${errText(err)}`);
    return { ok: false, code: 'internal_error', message: 'Le paiement n’a pas pu être lancé. Réessayez dans un instant.' };
  }
}

// ── b. Webhook ────────────────────────────────────────────────────────────

/** Bictorys demande TOUJOURS une réponse HTTP 200 (sinon 3 nouveaux envois) : le statut ne porte que le résultat. */
export interface CardWebhookResponse {
  status: 200;
  body: { received: boolean; result: string };
}

export async function handleCardWebhook(
  db: CardDb,
  api: BictorysCard,
  rawBody: string,
  headers: Record<string, string>,
  opts: { log?: Log } = {},
): Promise<CardWebhookResponse> {
  const log = opts.log ?? defaultLog;
  const done = (received: boolean, result: string): CardWebhookResponse => {
    log(`[carte] webhook : ${result}`);
    return { status: 200, body: { received, result } };
  };

  if (!api.status().ready) return done(false, 'not_configured');

  // 1. Authenticité AVANT toute lecture du contenu ; rien n'est enregistré sinon.
  let check: Awaited<ReturnType<BictorysCard['verifyWebhook']>>;
  try {
    check = await api.verifyWebhook(rawBody, headers);
  } catch (err) {
    return done(false, `verification_error: ${errText(err).slice(0, 100)}`);
  }
  if (!check.valid) return done(false, `invalid_signature:${check.reason}`);
  const event = check.event;
  if (!event) return done(true, 'ignored:unreadable');
  if (event.type && event.type !== 'payment') return done(true, `ignored:type_${event.type.slice(0, 20)}`);

  // 2. Journalisation unique avant traitement (anti-doublon : un statut par transaction Bictorys).
  const xofAmount = event.currency === 'XOF' ? event.amount : null;
  let recorded: { new: boolean; id: string | null; processed: boolean };
  try {
    recorded = await db.recordEvent({
      providerEventId: `${event.id}:${event.rawStatus ?? 'inconnu'}`.slice(0, 150),
      eventType: event.type || null,
      providerReference: event.id,
      reportedStatus: event.rawStatus,
      reportedAmount: xofAmount,
    });
  } catch (err) {
    return done(false, `record_error: ${errText(err).slice(0, 100)}`);
  }
  if (!recorded.id || (!recorded.new && recorded.processed)) return done(true, 'duplicate');
  const eventRowId = recorded.id;
  const finish = async (result: string, processed = true) => {
    if (processed) {
      try { await db.markEventProcessed(eventRowId, result); } catch (err) { log(`[carte] marquage impossible : ${errText(err)}`); }
    }
    return done(true, result);
  };

  try {
    // 3. La tentative Ezial : paymentReference (= merchantReference) = identifiant de notre tentative.
    const ref = event.paymentReference ?? event.merchantReference;
    if (!isUuid(ref)) return await finish('reference_absente');
    const tx = await db.findTransaction(ref);
    if (!tx) return await finish('transaction_introuvable');

    // 4. Jamais sur la foi du seul webhook : statut réel demandé à l'API (vérification ponctuelle).
    const real = await api.getStatus(event.id);
    if (!real.ok) {
      // Non marqué « traité » : la tâche de rapprochement reprendra cette tentative.
      return await finish(`verification_impossible: ${real.error.slice(0, 100)}`, false);
    }
    const res = await db.recordVerification({
      transactionId: tx.id,
      status: real.status,
      amount: event.amount,
      currency: event.currency,
      bictorysId: event.id,
      merchantFees: event.merchantFees,
      source: 'webhook',
    });
    return await finish(`verify:${res}`);
  } catch (err) {
    return await finish(`error: ${errText(err).slice(0, 120)}`, false);
  }
}

// ── c. Rapprochement (webhook perdu, page abandonnée) ─────────────────────

export interface CardReconcileSummary {
  ready: boolean;
  checked: number;
  results: Record<string, number>;
  error?: string;
}

export async function reconcileCardPayments(
  db: CardDb,
  api: BictorysCard,
  opts: { limit?: number; log?: Log; pauseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<CardReconcileSummary> {
  const log = opts.log ?? defaultLog;
  const st = api.status();
  try {
    await db.recordApiStatus(st.configured, st.ready, st.environment, st.refundApi, st.ready ? null : (st.reason ?? 'non configuré'));
  } catch (err) {
    log(`[carte] état de l'API non enregistré : ${errText(err)}`);
  }
  const summary: CardReconcileSummary = { ready: st.ready, checked: 0, results: {} };
  if (!st.ready) return { ...summary, error: 'not_configured' };

  const candidates = await db.candidates(opts.limit ?? 10);
  // En test, le pare-feu Bictorys bloque les requêtes trop rapprochées (5 s conseillées).
  const pause = opts.pauseMs ?? (st.environment === 'test' ? 5000 : 500);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (const [i, c] of candidates.entries()) {
    if (i > 0 && pause > 0) await sleep(pause);
    const real = await api.getStatus(c.reference);
    if (!real.ok) {
      summary.results.error = (summary.results.error ?? 0) + 1;
      continue;
    }
    try {
      const res = await db.recordVerification({
        transactionId: c.transaction_id,
        status: real.status,
        amount: null,
        currency: null,
        bictorysId: c.reference,
        merchantFees: null,
        source: 'reconcile',
      });
      summary.checked += 1;
      summary.results[res] = (summary.results[res] ?? 0) + 1;
    } catch (err) {
      log(`[carte] ${c.transaction_id} : vérification non enregistrée (${errText(err)})`);
    }
  }
  return summary;
}

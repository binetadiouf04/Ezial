// Supabase Edge Function — vérification périodique des paiements Orange Money et Wave.
//
// Appelée uniquement par pg_cron / pg_net (chaque minute, une fois planifiée),
// jamais par le site. Pour chaque tentative non close (QR en cours, anciens QR
// remplacés, créations incertaines ; commandes ET abonnements des boutiques), UNE recherche groupée chez Orange
// (limite de 60 requêtes/minute en sandbox), puis payments_record_verification.
// Aucune conclusion locale : une commande n'est annulée que par
// orders_finalize_unpaid, quand toutes ses tentatives sont closes chez Orange.
//
// Action « ?action=sandbox-test-numbers » (mode test uniquement) : numéros de test
// Orange (MERCHANT, CUSTOMER…), pour connaître le code marchand de test.
//
// Action ponctuelle « ?action=register-callback » : enregistre chez Orange
// l'adresse de payment-webhook et la clé ORANGE_MONEY_CALLBACK_API_KEY
// (Orange la renverra en « Authorization: Basic … » à chaque callback).
//
// Déploiement : supabase functions deploy payments-reconcile --no-verify-jwt
// Secrets :
//   Secret partagé (en-tête x-webhook-secret) : lu dans le coffre Supabase
//   (« payments_reconcile_secret », migration 6) ; PAYMENTS_RECONCILE_SECRET en secours.
//   PAYMENTS_ENVIRONMENT, ORANGE_MONEY_* — voir docs/orange-money/
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — fournis automatiquement.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAdapters, reconcileCollections } from '../_shared/payments/core.ts';
import type { AttemptKind, PaymentStatus, ReconcileCandidate, ReconcileDb } from '../_shared/payments/core.ts';
import { OrangeMoneyCollection, fetchSandboxTestNumbers, safeEqual } from '../_shared/payments/orange-money.ts';
import { paymentsEnv, reconcileSecret } from '../_shared/payments/vault.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';

const supabase = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// Wave : tentatives dont la session Checkout est créée (la référence est l'identifiant de session Wave) ;
// seule lecture : GET /v1/checkout/sessions/:id, puis le même enregistrement que pour Orange Money.
const waveDb: ReconcileDb = {
  async candidates(limit: number) {
    const { data, error } = await supabase.rpc('payments_reconcile_candidates_wave', { p_limit: limit });
    // Fonction absente (migration wave-testeurs-encaissement pas encore exécutée) : rien à vérifier côté Wave.
    if (error) return [];
    return ((data ?? []) as ReconcileCandidate[]).map((c) => ({ ...c, kind: 'order' as const }));
  },
  recordVerification: (...args) => db.recordVerification(...args),
};

const db: ReconcileDb = {
  async candidates(limit: number) {
    const { data, error } = await supabase.rpc('payments_reconcile_candidates', { p_limit: limit });
    if (error) throw new Error(error.message);
    const orders = ((data ?? []) as ReconcileCandidate[]).map((c) => ({ ...c, kind: 'order' as const }));
    // Tentatives de paiement d'ABONNEMENT (même format, order_id vide). Fonction absente (migration abonnement-om pas
    // encore exécutée) ou erreur : ignorées, la vérification des commandes continue exactement comme avant.
    const subs = await supabase.rpc('subscription_payments_reconcile_candidates', { p_limit: Math.min(limit, 25) });
    if (subs.error) return orders;
    return [...orders, ...((subs.data ?? []) as ReconcileCandidate[]).map((c) => ({ ...c, kind: 'subscription' as const }))];
  },
  async recordVerification(transactionId: string, status: PaymentStatus, amount: number | null, providerTransactionId: string | null, kind?: AttemptKind) {
    if (kind === 'subscription') {
      const { data, error } = await supabase.rpc('subscription_payments_record_verification', {
        p_attempt_id: transactionId,
        p_provider_status: status,
        p_amount: amount,
        p_provider_transaction_id: providerTransactionId,
      });
      if (error) throw new Error(error.message);
      return data as string;
    }
    const { data, error } = await supabase.rpc('payments_record_verification', {
      p_transaction_id: transactionId,
      p_provider_status: status,
      p_amount: amount,
      p_provider_transaction_id: providerTransactionId,
    });
    if (error) throw new Error(error.message);
    return data as string;
  },
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const expected = await reconcileSecret(supabase, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (expected.length < 24 || !safeEqual(req.headers.get('x-webhook-secret') ?? '', expected)) {
    return json({ error: 'Non autorisé.' }, 401);
  }
  const action = new URL(req.url).searchParams.get('action');
  // Mode test uniquement : numéros de test Orange (dont le code marchand), avant la configuration complète.
  if (action === 'sandbox-test-numbers') {
    const res = await fetchSandboxTestNumbers(Deno.env.toObject());
    return json(res, res.ok ? 200 : 502);
  }

  const adapters = createAdapters(await paymentsEnv(supabase, Deno.env.toObject())).collection;
  const adapter = adapters.orange_money;
  const wave = adapters.wave;
  const omReady = adapter.status().ready;
  const waveReady = wave.status().ready;
  if (!omReady && !waveReady) return json({ ok: false, result: 'not_configured', reason: adapter.status().reason }, 503);

  try {
    if (action === 'register-callback') {
      if (!omReady) return json({ ok: false, result: 'not_configured', reason: adapter.status().reason }, 503);
      const callbackUrl = `${SUPABASE_URL}/functions/v1/payment-webhook?provider=orange_money`;
      const res = await (adapter as OrangeMoneyCollection).registerCallback(callbackUrl);
      return json(res, res.ok ? 200 : 502);
    }
    const summary = omReady ? await reconcileCollections(db, adapter) : { checked: 0, results: {} as Record<string, number> };
    // Wave : vérification de secours indépendante (une erreur Wave ne bloque jamais Orange Money).
    let waveSummary: { checked: number; results: Record<string, number>; error?: string } | undefined;
    if (waveReady) {
      try { waveSummary = await reconcileCollections(waveDb, wave); } catch (err) {
        console.error('[paiements] rapprochement Wave :', err instanceof Error ? err.message : String(err));
        waveSummary = { checked: 0, results: {}, error: 'wave_error' };
      }
    }
    return json({ ok: !summary.error, ...summary, ...(waveSummary ? { wave: waveSummary } : {}) });
  } catch (err) {
    console.error('[paiements] payments-reconcile :', err instanceof Error ? err.message : String(err));
    return json({ ok: false, result: 'error' }, 500);
  }
});

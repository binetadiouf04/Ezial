// Supabase Edge Function — versements automatiques aux vendeurs (Wave /
// Orange Money) et rapprochement des versements incertains.
//
// Appelée uniquement par pg_cron / pg_net (toutes les 15 minutes, quand la
// personne l'aura planifiée — voir docs/paiements-decaissements.md), jamais
// par le site.
//
// ÉTAT ACTUEL : AUCUN VERSEMENT. Les adaptateurs de décaissement sont « non
// configurés » (voir ../_shared/payments/core.ts) : runPayouts enregistre
// seulement l'état des API puis s'arrête AVANT de préparer ou réserver le
// moindre versement. De plus, payment_settings.payouts_enabled vaut false.
//
// Déploiement : supabase functions deploy payouts-dispatch --no-verify-jwt
// Secrets :
//   PAYOUTS_DISPATCH_SECRET — facultatif ; à défaut, le secret « payments_reconcile_secret » du coffre ; même valeur
//                             que le secret Vault « payouts_dispatch_secret »
//                             lu par la tâche planifiée
//   PAYMENTS_ENVIRONMENT    — « sandbox » (défaut) ou « production »
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — fournis automatiquement.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAdapters, runPayouts } from '../_shared/payments/core.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';
import type { Capability, PaymentSettings, PayoutDb, PayoutOutcome, PayoutRow, Provider } from '../_shared/payments/core.ts';
import { runDriverWithdrawals, runReversals } from '../_shared/payments/walletPayouts.ts';
import type { ReversalDb, WithdrawalDb, WithdrawalRow } from '../_shared/payments/walletPayouts.ts';

const DISPATCH_SECRET = Deno.env.get('PAYOUTS_DISPATCH_SECRET') ?? '';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Comparaison à durée constante (évite de deviner le secret caractère par caractère). */
function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// Accès base : uniquement les fonctions RPC réservées à service_role.
const db: PayoutDb = {
  async recordProviderStatus(provider: Provider, capability: Capability, configured: boolean, ready: boolean, balance: number | null, error: string | null) {
    const { error: rpcError } = await supabase.rpc('payments_record_provider_status', {
      p_provider: provider,
      p_capability: capability,
      p_configured: configured,
      p_ready: ready,
      p_balance: balance,
      p_error: error,
    });
    if (rpcError) throw new Error(rpcError.message);
  },
  async toReconcile(limit: number) {
    const { data, error } = await supabase.rpc('payouts_to_reconcile', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as PayoutRow[];
  },
  async prepareDue() {
    const { data, error } = await supabase.rpc('payouts_prepare_due');
    if (error) throw new Error(error.message);
    return Number(data ?? 0);
  },
  async claimBatch(limit: number) {
    const { data, error } = await supabase.rpc('payouts_claim_batch', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as PayoutRow[];
  },
  async recordPayoutResult(payoutId: string, outcome: PayoutOutcome, providerReference: string | null, error: string | null) {
    const { data, error: rpcError } = await supabase.rpc('payouts_record_result', {
      p_payout_id: payoutId,
      p_outcome: outcome,
      p_provider_reference: providerReference,
      p_error: error,
    });
    if (rpcError) throw new Error(rpcError.message);
    return data as string;
  },
};

// Retraits des livreurs (Wave) : mêmes garanties, fonctions RPC réservées à service_role (docs/sql/wave-2-versements.sql).
const withdrawalDb: WithdrawalDb = {
  async toReconcile(limit) {
    const { data, error } = await supabase.rpc('driver_withdrawals_to_reconcile', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as WithdrawalRow[];
  },
  async claim(limit) {
    const { data, error } = await supabase.rpc('driver_withdrawals_claim', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as WithdrawalRow[];
  },
  async record(id, outcome, providerReference, err, fee) {
    const { data, error } = await supabase.rpc('driver_withdrawal_record_result', {
      p_id: id, p_outcome: outcome, p_provider_reference: providerReference, p_error: err, p_fee: fee,
    });
    if (error) throw new Error(error.message);
    return String(data);
  },
};

// Retraits des livreurs en Orange Money (docs/sql/livreurs-retrait-om-auto.sql) : mêmes garanties, même fonction
// d'envoi ; seules les lignes dont le moyen est Orange Money sont réservées et rapprochées ici.
const withdrawalDbOrange: WithdrawalDb = {
  async toReconcile(limit) {
    const { data, error } = await supabase.rpc('driver_withdrawals_to_reconcile', { p_limit: limit, p_provider: 'orange_money' });
    if (error) throw new Error(error.message);
    return (data ?? []) as WithdrawalRow[];
  },
  async claim(limit) {
    const { data, error } = await supabase.rpc('driver_withdrawals_claim', { p_limit: limit, p_provider: 'orange_money' });
    if (error) throw new Error(error.message);
    return (data ?? []) as WithdrawalRow[];
  },
  record: withdrawalDb.record,
};

// Reversements demandés par un administrateur (sommes à récupérer) : jamais automatiques.
const reversalDb: ReversalDb = {
  async toReverse(limit) {
    const { data, error } = await supabase.rpc('payout_recoveries_to_reverse', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; provider_reference: string }[];
  },
  async recordReversal(id, outcome, err) {
    const { data, error } = await supabase.rpc('payout_recovery_record_reversal', { p_id: id, p_outcome: outcome, p_error: err });
    if (error) throw new Error(error.message);
    return String(data);
  },
};

Deno.serve(async (req) => {
  // Sans secret configuré, on refuse tout : la fonction n'est pas prête.
  // Secret propre si saisi ; sinon le secret partagé des tâches de paiement du coffre (payments_reconcile_secret).
  const expected = DISPATCH_SECRET || await reconcileSecret(supabase, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (expected.length < 24) return json({ error: 'Service de versement non configuré.' }, 503);
  if (!safeEqual(req.headers.get('x-webhook-secret') ?? '', expected)) {
    return json({ error: 'Unauthorized' }, 401);
  }
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);

  try {
    const { data: settings, error } = await supabase
      .from('payment_settings')
      .select('collections_enabled, payouts_enabled, payout_frequency, payout_weekday')
      .maybeSingle();
    if (error) throw new Error(error.message);

    const adapters = createAdapters(Deno.env.toObject());
    const summary = await runPayouts(
      db,
      adapters,
      (settings as PaymentSettings | null) ?? { collections_enabled: false, payouts_enabled: false },
    );
    // Livreurs et reversements : indépendants des versements vendeurs (une erreur ici n'annule rien de ce qui précède).
    let drivers: unknown = null;
    let driversOrange: unknown = null;
    let reversals: unknown = null;
    try {
      drivers = await runDriverWithdrawals(withdrawalDb, adapters.disbursement.wave);
    } catch (err) {
      console.error('[retraits livreurs Wave] passage interrompu :', err instanceof Error ? err.message : String(err));
    }
    try {
      driversOrange = await runDriverWithdrawals(withdrawalDbOrange, adapters.disbursement.orange_money);
    } catch (err) {
      console.error('[retraits livreurs Orange Money] passage interrompu :', err instanceof Error ? err.message : String(err));
    }
    try {
      reversals = await runReversals(reversalDb, adapters.disbursement.wave);
    } catch (err) {
      console.error('[retraits livreurs] passage interrompu :', err instanceof Error ? err.message : String(err));
    }
    return json({ ok: !summary.error, environment: adapters.environment, ...summary, drivers, driversOrange, reversals }, summary.error ? 500 : 200);
  } catch (err) {
    // Erreur inattendue (ex. base injoignable) ; aucun numéro dans le message.
    console.error('[versements] passage interrompu :', err instanceof Error ? err.message : String(err));
    return json({ ok: false, error: 'Passage interrompu.' }, 500);
  }
});

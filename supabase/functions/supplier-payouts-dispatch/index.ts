// Versements automatiques aux fournisseurs (Orange Money Cash-In ; Wave non disponible : documentation non reçue) et rapprochement.
// Appelée uniquement par pg_cron / pg_net, jamais par le site. ÉTAT ACTUEL : AUCUN VERSEMENT — les interrupteurs de paiement sont éteints
// dans l'Admin (vérifiés par la base à chaque réservation) et l'adaptateur Orange reste éteint tant que ORANGE_MONEY_PAYOUT_ENABLED n'est pas « true ».
// Secrets : SUPPLIER_PAYOUTS_DISPATCH_SECRET (en-tête x-webhook-secret), PAYMENTS_ENVIRONMENT, secrets Orange Cash-In (voir docs/orange-money/cash-in.md).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAdapters } from '../_shared/payments/core.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';
import { runSupplierPayouts } from '../_shared/supplierPayouts.ts';
import type { SupplierPayoutDb, SupplierPayoutRow } from '../_shared/supplierPayouts.ts';

const SECRET = Deno.env.get('SUPPLIER_PAYOUTS_DISPATCH_SECRET') ?? '';
const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }
function safeEqual(a: string, b: string): boolean {
  const e = new TextEncoder(); const x = e.encode(a); const y = e.encode(b);
  let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0); return d === 0;
}

const db: SupplierPayoutDb = {
  async claim(providers, limit) {
    const { data, error } = await supabase.rpc('supplier_payout_claim', { p_providers: providers, p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as SupplierPayoutRow[];
  },
  async complete(id, outcome, providerReference, err) {
    const { data, error } = await supabase.rpc('supplier_payout_complete', { p_id: id, p_outcome: outcome, p_provider_reference: providerReference, p_error: err });
    if (error) throw new Error(error.message);
    return String(data);
  },
  async toReconcile(limit) {
    const { data, error } = await supabase.rpc('supplier_payout_to_reconcile', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as SupplierPayoutRow[];
  },
  async resolve(id, status, providerReference) {
    const { data, error } = await supabase.rpc('supplier_payout_resolve', { p_id: id, p_status: status, p_provider_reference: providerReference });
    if (error) throw new Error(error.message);
    return String(data);
  },
  async recordReady(ready, err) {
    await supabase.rpc('supplier_record_dispatch', { p_ready: ready, p_error: err });
  },
};

Deno.serve(async (req) => {
  // Secret propre si saisi ; sinon le secret partagé des tâches de paiement du coffre (payments_reconcile_secret).
  const expected = SECRET || await reconcileSecret(supabase, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (expected.length < 24) return json({ error: 'Service non configuré.' }, 503);
  if (!safeEqual(req.headers.get('x-webhook-secret') ?? '', expected)) return json({ error: 'Unauthorized' }, 401);
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  try {
    const adapters = createAdapters(Deno.env.toObject());
    const summary = await runSupplierPayouts(db, adapters.disbursement);
    return json({ ok: true, environment: adapters.environment, ...summary });
  } catch (err) {
    console.error('[versements fournisseurs] passage interrompu :', err instanceof Error ? err.message : String(err));
    return json({ ok: false, error: 'Passage interrompu.' }, 500);
  }
});

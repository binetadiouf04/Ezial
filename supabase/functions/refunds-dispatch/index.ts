// Remboursements clients automatiques (Orange Money Cash-In ; Wave non disponible) et rapprochement.
// Appelée uniquement par pg_cron / pg_net. ÉTAT ACTUEL : AUCUN ENVOI — interrupteurs éteints dans l'Admin (revérifiés par la base à chaque
// réservation) et adaptateur Orange éteint tant que ORANGE_MONEY_PAYOUT_ENABLED n'est pas « true ». Même moteur que les versements fournisseurs.
// Secrets : REFUNDS_DISPATCH_SECRET (en-tête x-webhook-secret), PAYMENTS_ENVIRONMENT, secrets Orange Cash-In (docs/orange-money/cash-in.md).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createAdapters } from '../_shared/payments/core.ts';
import { runSupplierPayouts } from '../_shared/supplierPayouts.ts';
import type { SupplierPayoutDb, SupplierPayoutRow } from '../_shared/supplierPayouts.ts';

const SECRET = Deno.env.get('REFUNDS_DISPATCH_SECRET') ?? '';
const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }
function safeEqual(a: string, b: string): boolean {
  const e = new TextEncoder(); const x = e.encode(a); const y = e.encode(b);
  let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0); return d === 0;
}

const db: SupplierPayoutDb = {
  async claim(providers, limit) {
    const { data, error } = await supabase.rpc('customer_refund_claim', { p_providers: providers, p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as SupplierPayoutRow[];
  },
  async complete(id, outcome, providerReference, err) {
    const { data, error } = await supabase.rpc('customer_refund_complete', { p_id: id, p_outcome: outcome, p_provider_reference: providerReference, p_error: err });
    if (error) throw new Error(error.message);
    return String(data);
  },
  async toReconcile(limit) {
    const { data, error } = await supabase.rpc('customer_refund_to_reconcile', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []) as SupplierPayoutRow[];
  },
  async resolve(id, status, providerReference) {
    const { data, error } = await supabase.rpc('customer_refund_resolve', { p_id: id, p_status: status, p_provider_reference: providerReference });
    if (error) throw new Error(error.message);
    return String(data);
  },
  async recordReady() { /* l'état des fournisseurs de paiement est déjà enregistré par les versements fournisseurs */ },
};

Deno.serve(async (req) => {
  if (!SECRET) return json({ error: 'Service non configuré.' }, 503);
  if (!safeEqual(req.headers.get('x-webhook-secret') ?? '', SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  try {
    const adapters = createAdapters(Deno.env.toObject());
    const summary = await runSupplierPayouts(db, adapters.disbursement);
    return json({ ok: true, environment: adapters.environment, ...summary });
  } catch (err) {
    console.error('[remboursements] passage interrompu :', err instanceof Error ? err.message : String(err));
    return json({ ok: false, error: 'Passage interrompu.' }, 500);
  }
});

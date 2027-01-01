// « Mon solde » : envoie le transfert que la propriétaire vient de demander vers SON numéro (docs/sql/mon-solde.sql), puis vérifie
// le résultat. Ne crée jamais de transfert. La base décide : interrupteur, montant disponible, limite du jour, un seul à la fois,
// jamais de renvoi automatique. Même moteur que les retraits des livreurs. Appelée par la base seulement (en-tête x-webhook-secret).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { OrangeMoneyDisbursement } from '../_shared/payments/orange-money-payout.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';
import { runDriverWithdrawals } from '../_shared/payments/walletPayouts.ts';
import type { WithdrawalDb, WithdrawalRow } from '../_shared/payments/walletPayouts.ts';
import { WaveDisbursement } from '../_shared/payments/wave-payout.ts';

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }
function safeEqual(a: string, b: string): boolean {
  const e = new TextEncoder(); const x = e.encode(a); const y = e.encode(b);
  let d = x.length ^ y.length; for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0); return d === 0;
}

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
const dbFor = (provider: 'wave' | 'orange_money'): WithdrawalDb => ({
  toReconcile: async () => ((await rpc('owner_transfers_to_reconcile', { p_provider: provider })) ?? []) as WithdrawalRow[],
  claim: async () => ((await rpc('owner_transfers_claim', { p_provider: provider })) ?? []) as WithdrawalRow[],
  record: async (id, outcome, ref, err, fee) => String(await rpc('owner_transfer_record_result', { p_id: id, p_outcome: outcome, p_provider_reference: ref, p_error: err, p_fee: fee })),
});

Deno.serve(async (req) => {
  const expected = await reconcileSecret(supabase, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (expected.length < 24) return json({ error: 'Service non configuré.' }, 503);
  if (!safeEqual(req.headers.get('x-webhook-secret') ?? '', expected)) return json({ error: 'Unauthorized' }, 401);
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const env = Deno.env.toObject();
  const environment = env.PAYMENTS_ENVIRONMENT === 'production' ? 'production' : 'sandbox';
  const adapters = { wave: new WaveDisbursement(environment, env), orange_money: new OrangeMoneyDisbursement(environment, env) };
  const out: Record<string, unknown> = {};
  let ok = true;
  for (const provider of ['wave', 'orange_money'] as const) {
    try { out[provider] = await runDriverWithdrawals(dbFor(provider), adapters[provider], { limit: 1, reason: 'Ezial : mon solde' }); }
    catch (err) { ok = false; console.error('[mon solde] passage interrompu :', provider, err instanceof Error ? err.message.replace(/\d{7,}/g, '•••') : 'erreur'); }
  }
  return json({ ok, ...out }, ok ? 200 : 500);
});

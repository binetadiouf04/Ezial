// Vérification de secours des paiements Wave (chaque minute, tâche planifiée wave-reconcile) — 28 déc. 2026.
// Le site est prévenu par la notification de Wave ; si elle se perd, une commande payée serait annulée à tort.
// LECTURE SEULE chez Wave (GET /v1/checkout/sessions/:id), puis même enregistrement que la notification
// (payments_record_verification ; abonnements des boutiques : subscription_payments_record_verification, 30 déc. 2026). Aucun paiement créé, aucun versement, aucune adresse ou clé dans les réponses.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const SESSION_ID = /^cos-[A-Za-z0-9]+$/;

function safeEqual(a: string, b: string): boolean {
  const e = new TextEncoder(); const x = e.encode(a); const y = e.encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

async function readSession(reference: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${env('WAVE_COLLECTION_API_KEY')}`, Accept: 'application/json' };
  const secret = env('WAVE_COLLECTION_SIGNING_SECRET');
  if (secret) {
    const t = String(Math.floor(Date.now() / 1000)); const e = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', e.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, e.encode(t)));
    headers['Wave-Signature'] = `t=${t},v1=${Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  const res = await fetch(`https://api.wave.com/v1/checkout/sessions/${reference}`, { headers, signal: AbortSignal.timeout(15000) });
  if (res.status !== 200) return { error: `HTTP ${res.status}` };
  const s = await res.json();
  if (!s || s.id !== reference) return { error: 'réponse illisible' };
  let status = s.checkout_status === 'complete' && s.payment_status === 'succeeded' ? 'confirmed'
    : s.checkout_status === 'expired' && s.payment_status !== 'succeeded' ? 'expired'
    : s.checkout_status === 'open' ? 'pending' : 'unknown';
  // Montant ou devise douteux : jamais de confirmation.
  const amount = status === 'confirmed' && s.currency === 'XOF' && /^[1-9]\d{0,14}$/.test(String(s.amount)) ? Number(s.amount) : null;
  if (status === 'confirmed' && amount === null) status = 'unknown';
  return { status, amount, clientReference: s.client_reference as string | null, transactionId: typeof s.transaction_id === 'string' ? s.transaction_id : null };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const { data: secret } = await db.rpc('payments_internal_secret', { p_name: 'payments_reconcile_secret' });
  if (typeof secret !== 'string' || secret.trim().length < 24 || !safeEqual(req.headers.get('x-webhook-secret') ?? '', secret.trim())) return json({ error: 'Non autorisé.' }, 401);
  if (!env('WAVE_COLLECTION_API_KEY').startsWith(env('PAYMENTS_ENVIRONMENT') === 'production' ? 'wave_sn_prod_' : 'wave_sn_test_')) return json({ ok: false, result: 'not_configured' }, 503);

  // Consultation d'une session (diagnostic) : rien n'est enregistré.
  const asked = new URL(req.url).searchParams.get('session');
  if (asked !== null) {
    if (!SESSION_ID.test(asked)) return json({ error: 'Session invalide.' }, 400);
    const r = await readSession(asked).catch(() => ({ error: 'réseau' }));
    return json('error' in r ? r : { status: r.status, amount: r.amount });
  }

  const { data, error } = await db.rpc('payments_reconcile_candidates_wave', { p_limit: 20 });
  if (error) return json({ ok: false, result: 'candidates' }, 500);
  // Abonnements : une lecture impossible ne bloque jamais les commandes.
  const subs = await db.rpc('subscription_payments_reconcile_candidates', { p_limit: 10, p_provider: 'wave' });
  if (subs.error) console.error('[wave-reconcile] abonnements illisibles');
  type Candidate = { transaction_id: string; reference: string; sub?: boolean };
  const candidates: Candidate[] = [...((data ?? []) as Candidate[]), ...((subs.data ?? []) as Candidate[]).map((c) => ({ ...c, sub: true }))];
  const results: Record<string, number> = {};
  for (const c of candidates) {
    let out = 'error';
    try {
      const r = SESSION_ID.test(c.reference) ? await readSession(c.reference) : { error: 'référence' };
      if ('error' in r) out = `read_error:${r.error}`;
      else if (r.clientReference !== c.transaction_id) out = 'client_reference_mismatch';
      else {
        const seen = { p_provider_status: r.status, p_amount: r.amount, p_provider_transaction_id: r.transactionId };
        const { data: res, error: e } = c.sub
          ? await db.rpc('subscription_payments_record_verification', { p_attempt_id: c.transaction_id, ...seen })
          : await db.rpc('payments_record_verification', { p_transaction_id: c.transaction_id, ...seen });
        out = e ? 'record_error' : `${c.sub ? 'abonnement_' : ''}${res}`;
      }
    } catch { out = 'network_error'; }
    if (/error|mismatch/.test(out)) console.error(`[wave-reconcile] ${c.transaction_id} : ${out}`);
    results[out] = (results[out] ?? 0) + 1;
  }
  return json({ ok: true, results });
});

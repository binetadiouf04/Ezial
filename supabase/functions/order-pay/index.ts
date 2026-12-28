// Paiement d'une commande par son lien privé (28 déc. 2026) : la cliente ouvre le lien envoyé par Ezial et paie sans se connecter.
// Corps : { orderNumber, key, provider: 'wave' | 'orange_money' }. La clé secrète du lien (64 caractères) est vérifiée par la base
// (payment_link_begin) ; le montant vient toujours de la commande. Le paiement n'est JAMAIS déclaré réussi ici : seules la
// notification de l'opérateur et les vérifications planifiées le confirment. Aucune clé ni donnée personnelle dans les réponses.
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => (Deno.env.get(k) ?? '').trim();
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const https = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/[^\s]+$/.test(v);
const host = (v: unknown, h: string) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && (u.hostname === h || u.hostname.endsWith('.' + h)); } catch { return false; } };
const prod = env('PAYMENTS_ENVIRONMENT') === 'production';
const RETRY = 'La page de paiement n’a pas pu s’ouvrir. Réessayez dans un instant ou choisissez l’autre moyen de paiement.';

interface Tx { id: string; amount: number; status: string; checkoutUrl: string | null; checkoutData: Record<string, unknown> | null; expiresAt: string | null }
interface Checkout { reference: string; url: string | null; data: Record<string, unknown> | null; expiresAt: string }

// ── Wave ──────────────────────────────────────────────────────────────────
async function wave(method: string, path: string, body?: unknown) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const headers: Record<string, string> = { Authorization: `Bearer ${env('WAVE_COLLECTION_API_KEY')}`, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const secret = env('WAVE_COLLECTION_SIGNING_SECRET');
  if (secret) {
    const t = String(Math.floor(Date.now() / 1000)); const e = new TextEncoder();
    const k = await crypto.subtle.importKey('raw', e.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const s = new Uint8Array(await crypto.subtle.sign('HMAC', k, e.encode(t + raw)));
    headers['Wave-Signature'] = `t=${t},v1=${Array.from(s, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  }
  const res = await fetch('https://api.wave.com' + path, { method, headers, body: body === undefined ? undefined : raw, signal: AbortSignal.timeout(15000) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function waveCheckout(tx: Tx, back: string): Promise<Checkout | null> {
  // Session déjà créée pour cette tentative (réponse perdue) : réutilisée, jamais une seconde.
  const found = await wave('GET', `/v1/checkout/sessions/search?client_reference=${encodeURIComponent(tx.id)}`);
  if (found.status !== 200) return null;
  const list = (Array.isArray(found.body) ? found.body : found.body?.result) ?? [];
  let s = list.find((x: Record<string, unknown>) => x?.client_reference === tx.id && x.checkout_status === 'open' && String(x.amount) === String(tx.amount));
  if (!s) {
    if (list.some((x: Record<string, unknown>) => x?.client_reference === tx.id && x.payment_status === 'succeeded')) return null;
    const r = await wave('POST', '/v1/checkout/sessions', { amount: String(tx.amount), currency: 'XOF', client_reference: tx.id, success_url: back, error_url: back });
    if (r.status !== 200 && r.status !== 201) { console.error(`[order-pay] ${tx.id} : Wave HTTP ${r.status}`); return null; }
    s = r.body;
  }
  if (!s || !/^cos-[A-Za-z0-9]+$/.test(String(s.id)) || !host(s.wave_launch_url, 'wave.com') || (s.client_reference && s.client_reference !== tx.id) || (s.amount && String(s.amount) !== String(tx.amount))) return null;
  const end = Date.parse(String(s.when_expires ?? ''));
  return { reference: s.id, url: s.wave_launch_url, data: null, expiresAt: new Date(Number.isNaN(end) ? Date.now() + 30 * 60_000 : end).toISOString() };
}

// ── Orange Money ──────────────────────────────────────────────────────────
async function orangeCheckout(tx: Tx, orderNumber: string, deadline: string, back: string): Promise<Checkout | null> {
  const base = prod ? 'https://api.orange-sonatel.com' : 'https://api.sandbox.orange-sonatel.com';
  const t = await fetch(base + '/oauth/v1/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id: env('ORANGE_MONEY_CLIENT_ID'), client_secret: env('ORANGE_MONEY_CLIENT_SECRET'), grant_type: 'client_credentials' }).toString() });
  const token = (await t.json().catch(() => null))?.access_token;
  if (t.status !== 200 || typeof token !== 'string') { console.error(`[order-pay] ${tx.id} : jeton Orange HTTP ${t.status}`); return null; }
  const validity = Math.min(1800, Math.max(60, Math.floor((Date.parse(deadline) - Date.now()) / 1000)));
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' };
  if (https(env('ORANGE_MONEY_CALLBACK_URL'))) headers['X-Callback-Url'] = env('ORANGE_MONEY_CALLBACK_URL');
  if (env('ORANGE_MONEY_API_KEY')) headers['X-Api-Key'] = env('ORANGE_MONEY_API_KEY');
  const name = (env('ORANGE_MONEY_MERCHANT_NAME') || 'Ezial').normalize('NFD').replace(/[^A-Za-z0-9 .-]/g, '').trim().slice(0, 40);
  const r = await fetch(base + '/api/eWallet/v4/qrcode', { method: 'POST', headers, signal: AbortSignal.timeout(15000), body: JSON.stringify({
    code: env('ORANGE_MONEY_MERCHANT_CODE'), name, amount: { value: tx.amount, unit: 'XOF' }, validity, reference: tx.id, metadata: { orderNumber }, callbackSuccessUrl: back, callbackCancelUrl: back }) });
  const b = await r.json().catch(() => null);
  if ((r.status !== 200 && r.status !== 201) || !b) { console.error(`[order-pay] ${tx.id} : QR Orange HTTP ${r.status}`); return null; }
  const om = host(b.deepLinks?.OM, 'orange-sonatel.com') ? b.deepLinks.OM : null;
  const maxit = host(b.deepLinks?.MAXIT, 'orange-sonatel.com') ? b.deepLinks.MAXIT : null;
  const deepLink = host(b.deepLink, 'orange-sonatel.com') ? b.deepLink : maxit ?? om;
  const qrCode = typeof b.qrCode === 'string' && b.qrCode.length <= 400000 && /^[A-Za-z0-9+/=\s]+$/.test(b.qrCode) ? b.qrCode.replace(/\s/g, '') : null;
  if (!qrCode && !deepLink) return null;
  const end = Date.parse(String(b.validFor?.endDateTime ?? ''));
  const validUntil = new Date(Number.isNaN(end) ? Date.now() + validity * 1000 : end).toISOString();
  return { reference: tx.id, url: null, expiresAt: validUntil,
    data: { kind: 'orange_money_qr', qrCode, deepLink, deepLinks: { maxit, om }, shortLink: null, qrId: typeof b.qrId === 'string' ? b.qrId.slice(0, 64) : null, validUntil } };
}

const answer = (tx: Tx, url: string | null, data: unknown, expiresAt: string | null) => json({ transactionId: tx.id, checkoutUrl: url, checkoutData: data ?? null, expiresAt });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const body = await req.json().catch(() => null) as { orderNumber?: unknown; key?: unknown; provider?: unknown } | null;
  const { orderNumber, key, provider } = body ?? {};
  if (typeof orderNumber !== 'string' || !/^EZI-\d{6}-\d{4,8}$/.test(orderNumber) || typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key) || (provider !== 'wave' && provider !== 'orange_money')) {
    return json({ error: 'Lien de paiement invalide.' }, 400);
  }
  try {
    const begin = () => db.rpc('payment_link_begin', { p_order_number: orderNumber, p_key: key, p_provider: provider });
    let { data, error } = await begin();
    if (!error && data?.close) {
      // Passage de Wave à Orange Money : la page Wave est fermée chez Wave AVANT d'ouvrir un autre paiement.
      const r = await wave('POST', `/v1/checkout/sessions/${data.close.reference}/expire`);
      if (r.status !== 200) return json({ error: r.status === 409 ? 'Votre paiement Wave est en cours de vérification. Patientez une minute.' : RETRY }, 409);
      await db.rpc('payments_fail', { p_transaction_id: data.close.id, p_status: 'expired', p_reason: 'Remplacée par Orange Money' });
      ({ data, error } = await begin());
    }
    if (error) return json({ error: error.code === 'P0001' ? error.message : RETRY }, error.code === 'P0001' ? 409 : 500);
    if (!data?.tx) return json({ error: RETRY }, 409);
    const tx = data.tx as Tx;
    if (tx.status === 'pending' && (tx.checkoutUrl || tx.checkoutData) && (!tx.expiresAt || Date.parse(tx.expiresAt) > Date.now() + 30_000)) return answer(tx, tx.checkoutUrl, tx.checkoutData, tx.expiresAt);
    const back = `https://www.ezial.net/suivi/${orderNumber}?cle=${key}`;
    const c = provider === 'wave' ? await waveCheckout(tx, back) : await orangeCheckout(tx, orderNumber, data.deadline, back);
    if (!c) return json({ error: RETRY }, 502);
    if (c.data) await db.from('payment_transactions').update({ checkout_data: c.data }).eq('id', tx.id);
    const { error: e } = await db.rpc('payments_set_pending', { p_transaction_id: tx.id, p_provider_reference: c.reference, p_checkout_url: c.url, p_expires_at: c.expiresAt });
    if (e) throw new Error(e.message);
    console.log(`[order-pay] ${tx.id} : ${provider} ouvert (${tx.amount} FCFA)`);
    return answer(tx, c.url, c.data, c.expiresAt);
  } catch (err) {
    console.error('[order-pay]', err instanceof Error ? err.message.slice(0, 200) : 'erreur');
    return json({ error: RETRY }, 500);
  }
});

// Supabase Edge Function « card-payments » — PAIEMENT PAR CARTE BANCAIRE (Visa / Mastercard) via Bictorys.
// Une seule fonction, quatre routes (chacune avec sa propre vérification d'accès) :
//
//   POST /functions/v1/card-payments/initiate   — site, client connecté (jeton vérifié par getUser) :
//        { orderId } → page de paiement sécurisée Bictorys. Le montant n'est jamais lu depuis la requête.
//   POST /functions/v1/card-payments/webhook    — Bictorys (URL à saisir dans Dashboard → Developers → Webhooks,
//        test ET production) : authenticité vérifiée (HMAC horodaté ou X-Secret-Key) avant toute lecture ;
//        réponse TOUJOURS HTTP 200, comme l'exige Bictorys.
//   POST /functions/v1/card-payments/reconcile  — tâche planifiée « card-payments-reconcile » (toutes les 5 min,
//        secret partagé payments_reconcile_secret) : vérifications ponctuelles + état de l'API pour Ezial Admin.
//   POST /functions/v1/card-payments/refund     — Ezial Admin (administrateur vérifié par la base) : remboursement
//        TOTAL par l'API Bictorys, ÉTEINT tant que BICTORYS_REFUND_API_ENABLED ≠ « true ».
//
// Rien n'est créé tant que la carte est éteinte (card_payment_settings) ou que les secrets Bictorys manquent.
// Déploiement : SANS vérification JWT de la plateforme (Bictorys et pg_cron n'ont pas de session Supabase) ;
// /initiate et /refund vérifient eux-mêmes le jeton de l'utilisateur.
// Secrets : BICTORYS_API_URL, BICTORYS_API_KEY, BICTORYS_WEBHOOK_SECRET ; facultatifs : BICTORYS_PRIVATE_KEY,
//   BICTORYS_REFUND_API_ENABLED, BICTORYS_CHECKOUT_MODE, PAYMENTS_RETURN_URL, PAYMENTS_CANCEL_URL
//   (voir docs/bictorys-carte.md) ; SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (automatiques).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BictorysCard } from '../_shared/payments/bictorys.ts';
import { handleCardWebhook, initiateCardPayment, reconcileCardPayments } from '../_shared/payments/card.ts';
import { cardDb } from '../_shared/payments/cardDb.ts';
import { isUuid } from '../_shared/payments/core.ts';
import { safeEqual } from '../_shared/payments/orange-money.ts';
import { reconcileSecret } from '../_shared/payments/vault.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const DEFAULT_RETURN_URL = 'https://www.ezial.net/compte/commande/{orderNumber}?paiement=retour&ref={transactionId}';
const DEFAULT_CANCEL_URL = 'https://www.ezial.net/compte/commande/{orderNumber}?paiement=annule&ref={transactionId}';
const MAX_BODY_BYTES = 64 * 1024;
const HTTP_STATUS = { not_available: 503, invalid_request: 400, refused: 409, provider_error: 502, internal_error: 500 } as const;

const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false, autoRefreshToken: false } });

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function userClient(req: Request) {
  return createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false, autoRefreshToken: false } });
}

// ── /initiate ─────────────────────────────────────────────────────────────
async function initiate(req: Request): Promise<Response> {
  if (!req.headers.get('Authorization')) return json({ error: 'Connectez-vous pour payer votre commande.', code: 'unauthenticated' }, 401);
  const { data: userData, error: userError } = await userClient(req).auth.getUser();
  if (userError || !userData.user) return json({ error: 'Connectez-vous pour payer votre commande.', code: 'unauthenticated' }, 401);
  let body: { orderId?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Demande de paiement invalide.', code: 'invalid_request' }, 400); }
  if (!isUuid(body?.orderId)) return json({ error: 'Demande de paiement invalide.', code: 'invalid_request' }, 400);
  try {
    const result = await initiateCardPayment(cardDb(admin), new BictorysCard(Deno.env.toObject()), {
      orderId: body.orderId,
      userId: userData.user.id,
      returnUrl: Deno.env.get('PAYMENTS_RETURN_URL') || DEFAULT_RETURN_URL,
      cancelUrl: Deno.env.get('PAYMENTS_CANCEL_URL') || DEFAULT_CANCEL_URL,
    });
    if (result.ok) return json({ transactionId: result.transactionId, checkoutUrl: result.checkoutUrl });
    return json({ error: result.message, code: result.code }, HTTP_STATUS[result.code]);
  } catch (err) {
    console.error('[carte] initiate :', err instanceof Error ? err.message.slice(0, 200) : 'erreur');
    return json({ error: 'Le paiement n’a pas pu être lancé. Réessayez dans un instant.', code: 'internal_error' }, 500);
  }
}

// ── /webhook (toujours HTTP 200) ──────────────────────────────────────────
async function webhook(req: Request): Promise<Response> {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return ok({ received: false, result: 'too_large' });
    const headers: Record<string, string> = {};
    req.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
    const res = await handleCardWebhook(cardDb(admin), new BictorysCard(Deno.env.toObject()), raw, headers);
    return ok(res.body);
  } catch (err) {
    console.error('[carte] webhook :', err instanceof Error ? err.message.slice(0, 200) : 'erreur');
    return ok({ received: false, result: 'error' });
  }
}

// ── /reconcile (tâche planifiée) ──────────────────────────────────────────
async function reconcile(req: Request): Promise<Response> {
  const expected = await reconcileSecret(admin, Deno.env.get('PAYMENTS_RECONCILE_SECRET'));
  if (expected.length < 24 || !safeEqual(req.headers.get('x-webhook-secret') ?? '', expected)) return json({ error: 'Non autorisé.' }, 401);
  try {
    const summary = await reconcileCardPayments(cardDb(admin), new BictorysCard(Deno.env.toObject()), { limit: 10 });
    return json({ ok: true, ...summary });
  } catch (err) {
    console.error('[carte] rapprochement :', err instanceof Error ? err.message.slice(0, 200) : 'erreur');
    return json({ ok: false, error: 'Passage interrompu.' }, 500);
  }
}

// ── /refund (Ezial Admin) ─────────────────────────────────────────────────
async function refund(req: Request): Promise<Response> {
  const asUser = userClient(req);
  const { data: userData, error: userError } = await asUser.auth.getUser();
  if (userError || !userData.user) return json({ error: 'Connexion requise.' }, 401);
  const api = new BictorysCard(Deno.env.toObject());
  if (!api.status().refundApi) {
    return json({ error: 'Remboursement par l’API Bictorys non activé : remboursez depuis le dashboard Bictorys, puis enregistrez la référence ici.', code: 'disabled' }, 503);
  }
  let body: { refundId?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Demande invalide.' }, 400); }
  if (!isUuid(body?.refundId)) return json({ error: 'Demande invalide.' }, 400);
  // admin_card_refund_prepare vérifie avec la session de l'appelant qu'il est administrateur.
  const { data: prep, error: prepError } = await asUser.rpc('admin_card_refund_prepare', { p_id: body.refundId });
  if (prepError) return json({ error: prepError.code === 'P0001' ? prepError.message : 'Remboursement impossible pour le moment.' }, 409);
  const bictorysId = String((prep as { bictorysTransactionId?: unknown })?.bictorysTransactionId ?? '');
  const res = await api.refund(bictorysId);
  const outcome = res.outcome === 'accepted' ? 'accepted' : res.outcome === 'uncertain' ? 'uncertain' : 'rejected';
  const error = 'error' in res ? res.error : null;
  const { data, error: doneError } = await admin.rpc('card_refund_complete', { p_id: body.refundId, p_outcome: outcome, p_admin: userData.user.id, p_error: error });
  if (doneError) {
    console.error('[carte] remboursement non enregistré :', doneError.message);
    return json({ error: 'Réponse de Bictorys reçue mais non enregistrée : vérifiez sur le dashboard Bictorys avant toute nouvelle tentative.' }, 500);
  }
  if (outcome === 'accepted') return json({ ok: true, result: data });
  if (outcome === 'uncertain') return json({ ok: false, result: data, error: 'Résultat incertain : vérifiez sur le dashboard Bictorys avant toute nouvelle tentative.' }, 202);
  return json({ ok: false, result: data, error: error ?? 'Remboursement refusé par Bictorys.' }, 422);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée.' }, 405);
  const route = new URL(req.url).pathname.split('/').filter(Boolean).pop();
  switch (route) {
    case 'initiate': return await initiate(req);
    case 'webhook': return await webhook(req);
    case 'reconcile': return await reconcile(req);
    case 'refund': return await refund(req);
    default: return json({ error: 'Adresse inconnue.' }, 404);
  }
});

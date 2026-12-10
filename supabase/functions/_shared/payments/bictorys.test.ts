// Tests du paiement carte Bictorys avec un FAUX serveur Bictorys : aucun appel réseau, aucune clé réelle
// (toutes les valeurs ci-dessous sont fictives).
// Lancer : node --experimental-strip-types --test supabase/functions/_shared/payments/bictorys.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { BICTORYS_URLS, BictorysCard, cleanKey, mapBictorysStatus, normalizeSenegalPhone, toAmount } from './bictorys.ts';
import type { FetchLike } from './orange-money.ts';
import { handleCardWebhook, initiateCardPayment, reconcileCardPayments } from './card.ts';
import type { CardDb, CardEventInput, CardTransactionRow, CardVerificationInput } from './card.ts';
import { UserFacingError } from './core.ts';

const PUB = 'test_public-CLEFFICTIVE0123456789';
const PRIV = 'test_secret-CLEFFICTIVE0123456789';
const WHS = 'whsec_FICTIF_0123456789abcdef';
const ENV = { BICTORYS_API_URL: BICTORYS_URLS.test, BICTORYS_API_KEY: PUB, BICTORYS_WEBHOOK_SECRET: WHS };
const SECRETS = [PUB, PRIV, WHS];
const TX = '44444444-4444-4444-8444-444444444444';
const ORDER = '55555555-5555-4555-8555-555555555555';
const USER = '66666666-6666-4666-8666-666666666666';
const BX = 'b1c2d3e4-0000-4000-8000-00000000abcd';
const NOW = Date.parse('2026-11-30T10:00:00Z');
const now = () => NOW;
const noSleep = async () => {};
const quiet = { log: () => {} };
const RETURN = 'https://www.ezial.net/compte/commande/{orderNumber}?paiement=retour&ref={transactionId}';
const CANCEL = 'https://www.ezial.net/compte/commande/{orderNumber}?paiement=annule&ref={transactionId}';

type Req = { method: string; url: string; headers: Record<string, string>; body?: string };
type Reply = { status: number; body?: unknown; raw?: string } | 'network';

class FakeBictorys {
  requests: Req[] = [];
  routes: Record<string, Reply[]> = {};
  fetch: FetchLike = async (url, init) => {
    this.requests.push({ method: init.method, url, headers: init.headers, body: init.body });
    const path = new URL(url).pathname;
    const queue = this.routes[`${init.method} ${path}`] ?? [];
    const reply = queue.length > 1 ? queue.shift()! : queue[0];
    if (!reply) return { status: 404, text: async () => '{"message":"Not found"}' };
    if (reply === 'network') throw new Error(`connexion interrompue (clé ${PUB})`);
    return { status: reply.status, text: async () => reply.raw ?? (reply.body === undefined ? '' : JSON.stringify(reply.body)) };
  };
  on(method: string, path: string, ...replies: Reply[]) { this.routes[`${method} ${path}`] = replies; return this; }
}

const api = (fake: FakeBictorys, env: Record<string, string> = ENV) => new BictorysCard(env, fake.fetch, { now, sleep: noSleep });
const CHARGE_OK = { status: 201, body: { transactionId: BX, redirectUrl: 'https://pay.test.bictorys.com/r/1', link: 'https://checkout.test.bictorys.com/c/1', qrCode: null, message: 'ok' } };

function noSecret(text: string) {
  for (const s of SECRETS) assert.ok(!text.includes(s), 'aucun secret dans les messages');
}

// ── Configuration ─────────────────────────────────────────────────────────

test('configuration : rien n’est prêt sans les trois secrets, ni avec une adresse ou une clé incohérente', () => {
  assert.equal(new BictorysCard({}).status().ready, false);
  assert.equal(new BictorysCard({}).status().configured, false);
  assert.match(new BictorysCard({ BICTORYS_API_KEY: PUB }).status().reason ?? '', /BICTORYS_API_URL/);
  assert.match(new BictorysCard({ ...ENV, BICTORYS_API_URL: 'https://evil.example.com' }).status().reason ?? '', /doit valoir/);
  assert.match(new BictorysCard({ ...ENV, BICTORYS_API_URL: BICTORYS_URLS.live }).status().reason ?? '', /préfixe attendu « public- »/);
  assert.match(new BictorysCard({ ...ENV, BICTORYS_PRIVATE_KEY: 'secret-PROD' }).status().reason ?? '', /clé privée/);
  assert.equal(new BictorysCard({ ...ENV, BICTORYS_API_KEY: 'test_public-abc\ndef' }).status().ready, true, 'retour à la ligne retiré');
  assert.equal(new BictorysCard({ ...ENV, BICTORYS_API_KEY: 'test_public-abc\u00a0d\u200bef' }).status().ready, true, 'espaces insécables et invisibles retirés');
  assert.equal(cleanKey('test_public\u2011abc \r\n def'), 'test_public-abcdef');
  assert.match(new BictorysCard({ ...ENV, BICTORYS_API_KEY: 'test_public-abcé' }).status().reason ?? '', /caractère invalide/);
  const ok = new BictorysCard(ENV).status();
  assert.deepEqual([ok.ready, ok.environment, ok.refundApi], [true, 'test', false]);
  const live = new BictorysCard({ BICTORYS_API_URL: 'https://api.bictorys.com/', BICTORYS_API_KEY: 'public-x', BICTORYS_WEBHOOK_SECRET: WHS }).status();
  assert.deepEqual([live.ready, live.environment], [true, 'live']);
  assert.equal(new BictorysCard({ ...ENV, BICTORYS_PRIVATE_KEY: PRIV, BICTORYS_REFUND_API_ENABLED: 'true' }).status().refundApi, true);
});

test('statuts Bictorys → Ezial (tableau de la documentation)', () => {
  assert.equal(mapBictorysStatus('succeeded'), 'confirmed');
  assert.equal(mapBictorysStatus('authorized'), 'confirmed');
  assert.equal(mapBictorysStatus('pending'), 'pending');
  assert.equal(mapBictorysStatus('processing'), 'pending');
  assert.equal(mapBictorysStatus('failed'), 'failed');
  assert.equal(mapBictorysStatus('cancelled'), 'cancelled');
  assert.equal(mapBictorysStatus('reversed'), 'reversed');
  assert.equal(mapBictorysStatus('autre'), 'unknown');
  assert.equal(mapBictorysStatus(undefined), 'unknown');
});

test('utilitaires : téléphone au format +221 sans espaces, montants entiers', () => {
  assert.equal(normalizeSenegalPhone('77 123 45 67'), '+221771234567');
  assert.equal(normalizeSenegalPhone('+221 78 765 43 21'), '+221787654321');
  assert.equal(normalizeSenegalPhone('12'), null);
  assert.equal(toAmount(31500), 31500);
  assert.equal(toAmount('31500'), 31500);
  assert.equal(toAmount(12.5), null);
  assert.equal(toAmount(-3), null);
});

// ── Création du paiement ──────────────────────────────────────────────────

test('création : POST /pay/v1/charges carte, clé publique, corps documenté (ErrorRedirectUrl), aucune donnée de carte', async () => {
  const fake = new FakeBictorys().on('POST', '/pay/v1/charges', CHARGE_OK);
  const res = await api(fake).createCharge({ paymentReference: TX, amount: 31500, successRedirectUrl: 'https://www.ezial.net/ok', errorRedirectUrl: 'https://www.ezial.net/ko', customer: { name: 'Awa Test', phone: '77 123 45 67', email: 'awa@example.com' } });
  assert.deepEqual(res, { ok: true, transactionId: BX, checkoutUrl: 'https://checkout.test.bictorys.com/c/1' });
  const req = fake.requests[0];
  assert.equal(req.url, `${BICTORYS_URLS.test}/pay/v1/charges?payment_type=card&payment_category=card`);
  assert.equal(req.headers['X-Api-Key'], PUB);
  assert.equal(req.headers['Content-Type'], 'application/json');
  const body = JSON.parse(req.body ?? '{}');
  assert.deepEqual(Object.keys(body).sort(), ['ErrorRedirectUrl', 'amount', 'country', 'currency', 'customerObject', 'paymentReference', 'successRedirectUrl']);
  assert.deepEqual([body.amount, body.currency, body.country, body.paymentReference], [31500, 'XOF', 'SN', TX]);
  assert.deepEqual(body.customerObject, { country: 'SN', name: 'Awa Test', phone: '+221771234567', email: 'awa@example.com' });
});

test('création : mode « hosted » (page Bictorys sans payment_type), repli sur redirectUrl', async () => {
  const fake = new FakeBictorys().on('POST', '/pay/v1/charges', { status: 201, body: { transactionId: BX, redirectUrl: 'https://pay.test.bictorys.com/r/1' } });
  const res = await api(fake, { ...ENV, BICTORYS_CHECKOUT_MODE: 'hosted' }).createCharge({ paymentReference: TX, amount: 5000, successRedirectUrl: 'https://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' });
  assert.deepEqual(res, { ok: true, transactionId: BX, checkoutUrl: 'https://pay.test.bictorys.com/r/1' });
  assert.equal(fake.requests[0].url, `${BICTORYS_URLS.test}/pay/v1/charges`);
});

test('création : pare-feu (403 HTML) → nouvel essai, puis succès ; 403 JSON « Access right » → pas de nouvel essai', async () => {
  const waf = { status: 403, raw: '<html><body>403 Forbidden</body></html>' };
  const fake = new FakeBictorys().on('POST', '/pay/v1/charges', waf, waf, CHARGE_OK);
  const res = await api(fake).createCharge({ paymentReference: TX, amount: 5000, successRedirectUrl: 'https://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' });
  assert.equal(res.ok, true);
  assert.equal(fake.requests.length, 3);
  const fake2 = new FakeBictorys().on('POST', '/pay/v1/charges', { status: 403, body: { message: 'Access right not sufficient' } });
  const res2 = await api(fake2).createCharge({ paymentReference: TX, amount: 5000, successRedirectUrl: 'https://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' });
  assert.equal(res2.ok, false);
  assert.equal(fake2.requests.length, 1);
});

test('création : erreurs 400 / 401 / 500 / réseau / réponse vide, sans secret ni numéro dans les messages', async () => {
  const cases: [Reply, boolean][] = [
    [{ status: 400, body: { message: 'wrong payment type for +221771234567' } }, false],
    [{ status: 401, body: { message: `bad key ${PUB}` } }, false],
    [{ status: 500, body: { message: 'boom' } }, true],
    ['network', true],
    [{ status: 200, raw: '' }, true],
    [{ status: 201, body: { transactionId: BX, link: 'http://insecure.example.com' } }, false],
  ];
  for (const [reply, retryable] of cases) {
    const fake = new FakeBictorys().on('POST', '/pay/v1/charges', reply);
    const res = await api(fake).createCharge({ paymentReference: TX, amount: 5000, successRedirectUrl: 'https://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.retryable, retryable, JSON.stringify(reply));
      noSecret(res.error);
      assert.ok(!res.error.includes('771234567'));
    }
  }
});

test('création : montant sous le minimum, adresses non https ou adaptateur non prêt → aucun appel', async () => {
  const fake = new FakeBictorys().on('POST', '/pay/v1/charges', CHARGE_OK);
  assert.equal((await api(fake).createCharge({ paymentReference: TX, amount: 99, successRedirectUrl: 'https://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' })).ok, false);
  assert.equal((await api(fake).createCharge({ paymentReference: TX, amount: 500, successRedirectUrl: 'http://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' })).ok, false);
  assert.equal((await new BictorysCard({}, fake.fetch).createCharge({ paymentReference: TX, amount: 500, successRedirectUrl: 'https://a.fr/ok', errorRedirectUrl: 'https://a.fr/ko' })).ok, false);
  assert.equal(fake.requests.length, 0);
});

// ── Statut ────────────────────────────────────────────────────────────────

test('statut : GET /pay/v1/transactions/{id}/status avec la clé publique ; 404 = introuvable', async () => {
  const fake = new FakeBictorys().on('GET', `/pay/v1/transactions/${BX}/status`, { status: 200, body: { status: 'authorized' } });
  assert.deepEqual(await api(fake).getStatus(BX), { ok: true, status: 'confirmed', raw: 'authorized' });
  assert.equal(fake.requests[0].headers['X-Api-Key'], PUB);
  assert.equal(fake.requests[0].method, 'GET');
  const fake404 = new FakeBictorys();
  assert.deepEqual(await api(fake404).getStatus(BX), { ok: true, status: 'not_found', raw: null });
  const bad = await api(new FakeBictorys().on('GET', `/pay/v1/transactions/${BX}/status`, { status: 502 })).getStatus(BX);
  assert.deepEqual(bad, { ok: false, retryable: true, error: 'Statut Bictorys indisponible (502).' });
  assert.equal((await api(fake).getStatus('../x')).ok, false);
});

// ── Webhook ───────────────────────────────────────────────────────────────

function payload(over: Record<string, unknown> = {}) {
  return JSON.stringify({ id: BX, merchantId: 'm1', type: 'payment', amount: 31500, currency: 'XOF', paymentReference: TX, merchantReference: TX, status: 'succeeded', paymentChannel: 'card', pspName: 'psp', paymentMeans: '4242 **** **** 4242', merchantFees: 750, customerFees: 0, timestamp: '2026-11-30T10:00:00Z', ...over });
}
function signed(body: string, ts = String(NOW), secret = WHS) {
  return { 'x-webhook-signature': createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex'), 'x-webhook-timestamp': ts, 'x-secret-key': WHS };
}

test('webhook : signature HMAC `${timestamp}.${corps}` vérifiée, fenêtre de 5 minutes, clé statique en repli', async () => {
  const a = api(new FakeBictorys());
  const body = payload();
  const ok = await a.verifyWebhook(body, signed(body));
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.method, 'hmac');
    assert.deepEqual([ok.event?.id, ok.event?.status, ok.event?.amount, ok.event?.currency, ok.event?.paymentReference, ok.event?.merchantFees], [BX, 'confirmed', 31500, 'XOF', TX, 750]);
    assert.ok(!JSON.stringify(ok.event).includes('4242'), 'le moyen de paiement masqué n’est même pas conservé');
  }
  assert.deepEqual(await a.verifyWebhook(body, { ...signed(body), 'x-webhook-signature': '00' }), { valid: false, reason: 'signature' });
  assert.deepEqual(await a.verifyWebhook(body + ' ', signed(body)), { valid: false, reason: 'signature' });
  assert.deepEqual(await a.verifyWebhook(body, signed(body, String(NOW - 6 * 60 * 1000))), { valid: false, reason: 'timestamp' });
  assert.deepEqual(await a.verifyWebhook(body, signed(body, String(NOW), 'autre-secret')), { valid: false, reason: 'signature' });
  const fallback = await a.verifyWebhook(body, { 'X-Secret-Key': WHS });
  assert.equal(fallback.valid && fallback.method, 'secret_key');
  assert.deepEqual(await a.verifyWebhook(body, { 'x-secret-key': 'mauvais' }), { valid: false, reason: 'secret_key' });
  assert.deepEqual(await a.verifyWebhook(body, {}), { valid: false, reason: 'unsigned' });
  assert.deepEqual(await new BictorysCard({}).verifyWebhook(body, signed(body)), { valid: false, reason: 'not_configured' });
});

// ── Remboursement ─────────────────────────────────────────────────────────

test('remboursement : éteint par défaut ; activé → PUT /pay/v1/transactions/{id}/refund avec la clé privée', async () => {
  const fake = new FakeBictorys().on('PUT', `/pay/v1/transactions/${BX}/refund`, { status: 200, body: {} });
  assert.equal((await api(fake).refund(BX)).outcome, 'disabled');
  assert.equal((await api(fake, { ...ENV, BICTORYS_REFUND_API_ENABLED: 'true' }).refund(BX)).outcome, 'disabled', 'sans clé privée');
  assert.equal(fake.requests.length, 0);
  const on = api(fake, { ...ENV, BICTORYS_PRIVATE_KEY: PRIV, BICTORYS_REFUND_API_ENABLED: 'true' });
  assert.deepEqual(await on.refund(BX), { outcome: 'accepted' });
  assert.equal(fake.requests[0].headers['X-Api-Key'], PRIV);
  const refused = await api(new FakeBictorys().on('PUT', `/pay/v1/transactions/${BX}/refund`, { status: 400, body: { message: 'déjà remboursé' } }), { ...ENV, BICTORYS_PRIVATE_KEY: PRIV, BICTORYS_REFUND_API_ENABLED: 'true' }).refund(BX);
  assert.equal(refused.outcome, 'rejected');
  const unsure = await api(new FakeBictorys().on('PUT', `/pay/v1/transactions/${BX}/refund`, 'network'), { ...ENV, BICTORYS_PRIVATE_KEY: PRIV, BICTORYS_REFUND_API_ENABLED: 'true' }).refund(BX);
  assert.equal(unsure.outcome, 'uncertain');
  if (unsure.outcome === 'uncertain') noSecret(unsure.error);
});

// ── Orchestration (base simulée) ──────────────────────────────────────────

class FakeDb implements CardDb {
  tx: CardTransactionRow = { id: TX, order_id: ORDER, status: 'initiated', amount: 31500, provider_reference: null, checkout_url: null, expires_at: null };
  events = new Map<string, { id: string; processed: boolean; result?: string }>();
  verifications: CardVerificationInput[] = [];
  failed: string[] = [];
  pending: unknown[] = [];
  api: unknown[] = [];
  createError: Error | null = null;
  verifyResult = 'confirm:confirmed';
  async createTransaction() { if (this.createError) throw this.createError; return { ...this.tx }; }
  async orderInfo() { return { order_number: 'EZI-261130-000001', first_name: 'Awa', last_name: 'Test', phone: '77 123 45 67', email: null, payment_deadline: new Date(NOW + 30 * 60 * 1000).toISOString() }; }
  async setPending(id: string, ref: string, url: string, exp: string | null) { this.pending.push([id, ref, url, exp]); }
  async fail(id: string, status: string, reason: string) { this.failed.push(`${id}:${status}:${reason}`); return status; }
  async recordEvent(e: CardEventInput) {
    const existing = this.events.get(e.providerEventId);
    if (existing) return { new: false, id: existing.id, processed: existing.processed };
    const row = { id: `ev${this.events.size + 1}`, processed: false };
    this.events.set(e.providerEventId, row);
    return { new: true, id: row.id, processed: false };
  }
  async markEventProcessed(id: string, result: string) { for (const v of this.events.values()) if (v.id === id) { v.processed = true; v.result = result; } }
  async findTransaction(id: string) { return id === TX ? { ...this.tx } : null; }
  async recordVerification(v: CardVerificationInput) { this.verifications.push(v); return this.verifyResult; }
  async candidates() { return [{ transaction_id: TX, reference: BX }, { transaction_id: TX, reference: 'b2' }]; }
  async recordApiStatus(...a: unknown[]) { this.api.push(a); }
}

test('lancement : tentative serveur, page Bictorys créée et enregistrée, adresses de retour complétées', async () => {
  const fake = new FakeBictorys().on('POST', '/pay/v1/charges', CHARGE_OK);
  const db = new FakeDb();
  const res = await initiateCardPayment(db, api(fake), { orderId: ORDER, userId: USER, returnUrl: RETURN, cancelUrl: CANCEL }, { ...quiet, now });
  assert.deepEqual(res, { ok: true, checkoutUrl: 'https://checkout.test.bictorys.com/c/1', transactionId: TX, reused: false });
  const body = JSON.parse(fake.requests[0].body ?? '{}');
  assert.equal(body.successRedirectUrl, `https://www.ezial.net/compte/commande/EZI-261130-000001?paiement=retour&ref=${TX}`);
  assert.equal(body.ErrorRedirectUrl, `https://www.ezial.net/compte/commande/EZI-261130-000001?paiement=annule&ref=${TX}`);
  assert.equal(body.amount, 31500, 'montant relu en base, jamais fourni par le navigateur');
  assert.equal((db.pending[0] as unknown[])[1], BX);
});

test('lancement : page encore valable réutilisée sans appel ; refus Bictorys → tentative close ; non prêt / refus base', async () => {
  const fake = new FakeBictorys().on('POST', '/pay/v1/charges', { status: 400, body: { message: 'country not available' } });
  const db = new FakeDb();
  db.tx = { ...db.tx, status: 'pending', provider_reference: BX, checkout_url: 'https://checkout.test.bictorys.com/c/1', expires_at: new Date(NOW + 60000).toISOString() };
  const reused = await initiateCardPayment(db, api(fake), { orderId: ORDER, userId: USER, returnUrl: RETURN, cancelUrl: CANCEL }, { ...quiet, now });
  assert.equal(reused.ok && reused.reused, true);
  assert.equal(fake.requests.length, 0);
  db.tx = { ...db.tx, status: 'initiated', provider_reference: null, checkout_url: null };
  const refused = await initiateCardPayment(db, api(fake), { orderId: ORDER, userId: USER, returnUrl: RETURN, cancelUrl: CANCEL }, { ...quiet, now });
  assert.equal(refused.ok, false);
  assert.match(db.failed[0], /failed/);
  const notReady = await initiateCardPayment(db, new BictorysCard({}), { orderId: ORDER, userId: USER, returnUrl: RETURN, cancelUrl: CANCEL }, quiet);
  assert.equal(!notReady.ok && notReady.code, 'not_available');
  db.createError = new UserFacingError('Cette commande est déjà payée.');
  const paid = await initiateCardPayment(db, api(fake), { orderId: ORDER, userId: USER, returnUrl: RETURN, cancelUrl: CANCEL }, quiet);
  assert.deepEqual(paid, { ok: false, code: 'refused', message: 'Cette commande est déjà payée.' });
  const bad = await initiateCardPayment(db, api(fake), { orderId: 'x', userId: USER, returnUrl: RETURN, cancelUrl: CANCEL }, quiet);
  assert.equal(!bad.ok && bad.code, 'invalid_request');
});

test('webhook : toujours HTTP 200 ; signature invalide → rien n’est enregistré', async () => {
  const db = new FakeDb();
  const body = payload();
  const res = await handleCardWebhook(db, api(new FakeBictorys()), body, { 'x-secret-key': 'faux' }, quiet);
  assert.deepEqual(res, { status: 200, body: { received: false, result: 'invalid_signature:secret_key' } });
  assert.equal(db.events.size, 0);
  const nc = await handleCardWebhook(db, new BictorysCard({}), body, signed(body), quiet);
  assert.equal(nc.status, 200);
});

test('webhook : journalisé avant traitement, statut redemandé à l’API, montant / devise / frais transmis à la base', async () => {
  const fake = new FakeBictorys().on('GET', `/pay/v1/transactions/${BX}/status`, { status: 200, body: { status: 'succeeded' } });
  const db = new FakeDb();
  const body = payload();
  const res = await handleCardWebhook(db, api(fake), body, signed(body), quiet);
  assert.deepEqual(res, { status: 200, body: { received: true, result: 'verify:confirm:confirmed' } });
  assert.deepEqual(db.verifications[0], { transactionId: TX, status: 'confirmed', amount: 31500, currency: 'XOF', bictorysId: BX, merchantFees: 750, source: 'webhook' });
  assert.equal(fake.requests.length, 1, 'une seule vérification ponctuelle');
  // Rejoué : aucun double traitement
  const again = await handleCardWebhook(db, api(fake), body, signed(body), quiet);
  assert.equal(again.body.result, 'duplicate');
  assert.equal(db.verifications.length, 1);
});

test('webhook : le statut de l’API prévaut sur celui du webhook (webhook « succeeded », API « failed »)', async () => {
  const fake = new FakeBictorys().on('GET', `/pay/v1/transactions/${BX}/status`, { status: 200, body: { status: 'failed' } });
  const db = new FakeDb();
  db.verifyResult = 'fail:failed';
  const body = payload();
  await handleCardWebhook(db, api(fake), body, signed(body), quiet);
  assert.equal(db.verifications[0].status, 'failed');
});

test('webhook : API injoignable → événement laissé « non traité » pour le rapprochement ; référence inconnue ou autre type ignorés', async () => {
  const fake = new FakeBictorys().on('GET', `/pay/v1/transactions/${BX}/status`, 'network');
  const db = new FakeDb();
  const body = payload();
  const res = await handleCardWebhook(db, api(fake), body, signed(body), quiet);
  assert.match(res.body.result, /verification_impossible/);
  assert.equal([...db.events.values()][0].processed, false);
  assert.equal(db.verifications.length, 0);
  // Nouvel envoi du même événement : retraité (pas ignoré comme doublon)
  fake.on('GET', `/pay/v1/transactions/${BX}/status`, { status: 200, body: { status: 'succeeded' } });
  const retry = await handleCardWebhook(db, api(fake), body, signed(body), quiet);
  assert.equal(retry.body.result, 'verify:confirm:confirmed');
  const unknownRef = payload({ id: 'autre', paymentReference: '77777777-7777-4777-8777-777777777777', merchantReference: null });
  assert.equal((await handleCardWebhook(db, api(fake), unknownRef, signed(unknownRef), quiet)).body.result, 'transaction_introuvable');
  const payout = payload({ id: 'p1', type: 'payout' });
  assert.match((await handleCardWebhook(db, api(fake), payout, signed(payout), quiet)).body.result, /ignored:type_payout/);
  const noRef = payload({ id: 'n1', paymentReference: 'abc', merchantReference: null });
  assert.equal((await handleCardWebhook(db, api(fake), noRef, signed(noRef), quiet)).body.result, 'reference_absente');
});

test('rapprochement : état de l’API enregistré, vérifications ponctuelles espacées, sans montant (fourni par le webhook authentifié)', async () => {
  const fake = new FakeBictorys()
    .on('GET', `/pay/v1/transactions/${BX}/status`, { status: 200, body: { status: 'succeeded' } })
    .on('GET', '/pay/v1/transactions/b2/status', { status: 200, body: { status: 'pending' } });
  const db = new FakeDb();
  db.verifyResult = 'waiting';
  const pauses: number[] = [];
  const sum = await reconcileCardPayments(db, api(fake), { ...quiet, sleep: async (ms) => { pauses.push(ms); } });
  assert.deepEqual(db.api[0], [true, true, 'test', false, null]);
  assert.equal(sum.checked, 2);
  assert.deepEqual(pauses, [5000], 'en test : 5 s entre deux requêtes (pare-feu Bictorys)');
  assert.deepEqual(db.verifications.map((v) => [v.status, v.amount, v.bictorysId, v.source]), [['confirmed', null, BX, 'reconcile'], ['pending', null, 'b2', 'reconcile']]);
  const off = new FakeDb();
  const none = await reconcileCardPayments(off, new BictorysCard({}), quiet);
  assert.equal(none.error, 'not_configured');
  assert.deepEqual(off.api[0], [false, false, null, false, 'Secrets manquants : BICTORYS_API_URL, BICTORYS_API_KEY, BICTORYS_WEBHOOK_SECRET.']);
});

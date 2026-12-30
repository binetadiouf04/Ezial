// Tests du paiement d'abonnement — aucun appel réseau. Lancer : node --test supabase/functions/_shared/payments/subscription.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UserFacingError, handleCollectionWebhook, reconcileCollections } from './core.ts';
import type { CheckoutData, CheckoutRequest, CheckoutResult, CollectionAdapter, PaymentStatusResult, Provider, WebhookDb, ReconcileDb } from './core.ts';
import { initiateSubscriptionPayment, isBillingPeriod, subscriptionLabel, subscriptionProviderOpen } from './subscription.ts';
import type { SubscriptionAttemptRow, SubscriptionInitiateDb } from './subscription.ts';

const SHOP = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ATT = '33333333-3333-4333-8333-333333333333';
const quiet = { log: () => {} };
const RET = 'https://www.ezial.net/abonnement/retour?paiement=retour&ref={transactionId}';
const CAN = 'https://www.ezial.net/abonnement/retour?paiement=annule&ref={transactionId}';
const DATA: CheckoutData = { kind: 'orange_money_qr', qrCode: 'QUJD', deepLink: 'https://maxit.example.test/x', deepLinks: { maxit: 'https://maxit.example.test/x', om: null }, shortLink: null, qrId: 'q', validUntil: '2030-01-01T00:00:00.000Z' };

class Fake implements CollectionAdapter {
  provider: Provider = 'orange_money';
  ready = true; checkouts: CheckoutRequest[] = []; result: CheckoutResult = { ok: true, providerReference: ATT, checkoutUrl: null, checkoutData: DATA, expiresAt: '2030-01-01T00:00:00.000Z' };
  status() { return { configured: true, ready: this.ready, reason: 'non prêt' }; }
  createCheckout(r: CheckoutRequest) { this.checkouts.push(r); return Promise.resolve(this.result); }
  verifyWebhook() { return Promise.resolve({ valid: true, event: { eventId: 'e1', type: 't', providerReference: ATT, status: 'confirmed' as const, amount: 6000 } }); }
  getPaymentStatus(): Promise<PaymentStatusResult> { return Promise.resolve({ status: 'confirmed', amount: 6000, providerTransactionId: 'MP1' }); }
}
function fakeDb(row: Partial<SubscriptionAttemptRow> = {}, err?: Error) {
  const calls: string[] = [];
  const attempt: SubscriptionAttemptRow = { id: ATT, shop_id: SHOP, provider: 'orange_money', billing_period: 'quarterly', status: 'initiated', amount: 6000, currency: 'XOF', idempotency_key: 'k', provider_reference: null, checkout_url: null, expires_at: null, ...row };
  const db: SubscriptionInitiateDb & { args: unknown[] } = {
    args: [],
    createAttempt: (...a) => { db.args = a; calls.push('create'); return err ? Promise.reject(err) : Promise.resolve(attempt); },
    saveCheckoutData: () => { calls.push('save'); return Promise.resolve(); },
    setPending: () => { calls.push('pending'); return Promise.resolve(); },
    fail: () => { calls.push('fail'); return Promise.resolve('failed'); },
  };
  return { db, calls };
}
const input = { shopId: SHOP, billingPeriod: 'quarterly' as const, provider: 'orange_money' as const, userId: USER, returnUrl: RET, cancelUrl: CAN };
const on = { enabled: true, ...quiet };

test('QR créé : montant de la base, validité 30 min, adresse de retour avec ref non devinable', async () => {
  const a = new Fake(); const { db, calls } = fakeDb();
  const r = await initiateSubscriptionPayment(db, a, input, on);
  assert.ok(r.ok && r.amount === 6000 && r.transactionId === ATT && r.checkoutData);
  assert.deepEqual(calls, ['create', 'save', 'pending']);
  assert.equal(a.checkouts[0].amount, 6000);
  assert.equal(a.checkouts[0].validitySeconds, 1800);
  assert.equal(a.checkouts[0].returnUrl, `https://www.ezial.net/abonnement/retour?paiement=retour&ref=${ATT}`);
  assert.equal(a.checkouts[0].orderNumber, subscriptionLabel(ATT));
  assert.deepEqual(db.args, [SHOP, 'quarterly', 'orange_money', USER]);
});
test('le montant ne vient jamais de la requête : champ amount ignoré', async () => {
  const a = new Fake(); const { db } = fakeDb({ amount: 20000, billing_period: 'annual' });
  const r = await initiateSubscriptionPayment(db, a, { ...input, billingPeriod: 'annual', amount: 1 } as never, on);
  assert.ok(r.ok && r.amount === 20000); assert.equal(a.checkouts[0].amount, 20000);
});
test('le plan de test test_25 n\'existe plus', () => {
  assert.ok(!isBillingPeriod('test_25') && isBillingPeriod('quarterly') && isBillingPeriod('annual'));
});
test('Wave : page de paiement créée (session et adresse enregistrées), réutilisée tant qu\'elle est valable', async () => {
  const URL = 'https://pay.wave.com/c/cos-ABC123';
  const w = Object.assign(new Fake(), { provider: 'wave' as Provider, result: { ok: true, providerReference: 'cos-ABC123', checkoutUrl: URL, expiresAt: '2030-01-01T00:00:00.000Z' } as CheckoutResult });
  const wi = { ...input, provider: 'wave' as const };
  let f = fakeDb({ provider: 'wave' });
  let r = await initiateSubscriptionPayment(f.db, w, wi, on);
  assert.ok(r.ok && r.checkoutUrl === URL && r.checkoutData === null && r.amount === 6000);
  assert.deepEqual(f.calls, ['create', 'pending']); assert.equal(w.checkouts[0].amount, 6000);
  assert.equal(w.checkouts[0].returnUrl, `https://www.ezial.net/abonnement/retour?paiement=retour&ref=${ATT}`);
  f = fakeDb({ provider: 'wave', status: 'pending', checkout_url: URL, expires_at: '2030-01-01T00:00:00.000Z' });
  w.checkouts.length = 0;
  r = await initiateSubscriptionPayment(f.db, w, wi, on);
  assert.ok(r.ok && r.checkoutUrl === URL); assert.equal(w.checkouts.length, 0); assert.deepEqual(f.calls, ['create']);
  // adresse non conforme (pas https) ou réponse sans session : refus, rien n'est enregistré comme « en attente »
  for (const bad of [{ ok: true, providerReference: 'cos-1', checkoutUrl: 'http://x', expiresAt: null }, { ok: true, providerReference: 'cos-1', checkoutUrl: null, expiresAt: null }] as CheckoutResult[]) {
    const w2 = Object.assign(new Fake(), { provider: 'wave' as Provider, result: bad }); f = fakeDb({ provider: 'wave' });
    r = await initiateSubscriptionPayment(f.db, w2, wi, on);
    assert.ok(!r.ok && r.code === 'provider_error' && /Wave/.test(r.message)); assert.deepEqual(f.calls, ['create']);
  }
});
test('QR encore valable réutilisé : aucun second QR', async () => {
  const a = new Fake(); const { db, calls } = fakeDb({ status: 'pending', checkout_data: DATA, expires_at: '2030-01-01T00:00:00.000Z' });
  const r = await initiateSubscriptionPayment(db, a, input, on);
  assert.ok(r.ok); assert.equal(a.checkouts.length, 0); assert.deepEqual(calls, ['create']);
});
test('moyen fermé, adaptateur non prêt, adaptateur d\'un autre moyen : rien n\'est écrit', async () => {
  for (const [adapter, opts, inp] of [
    [new Fake(), { enabled: false, ...quiet }, input],
    [Object.assign(new Fake(), { ready: false }), on, input],
    [Object.assign(new Fake(), { provider: 'wave' as Provider }), on, input],
  ] as const) {
    const { db, calls } = fakeDb();
    const r = await initiateSubscriptionPayment(db, adapter, inp, opts);
    assert.ok(!r.ok && (r.code === 'not_available' || r.code === 'invalid_request')); assert.deepEqual(calls, []);
  }
});
test('requête invalide et adresses non https', async () => {
  const { db, calls } = fakeDb();
  assert.ok(!(await initiateSubscriptionPayment(db, new Fake(), { ...input, shopId: 'x' }, on)).ok);
  assert.ok(!(await initiateSubscriptionPayment(db, new Fake(), { ...input, billingPeriod: 'mensuel' as never }, on)).ok);
  const r = await initiateSubscriptionPayment(db, new Fake(), { ...input, returnUrl: 'http://x' }, on);
  assert.ok(!r.ok && r.code === 'not_available'); assert.deepEqual(calls, []);
  assert.ok(isBillingPeriod('annual') && !isBillingPeriod('especes'));
});
test('refus de la base (boutique d\'un autre) : message métier, 409', async () => {
  const { db } = fakeDb({}, new UserFacingError('Boutique introuvable.'));
  const r = await initiateSubscriptionPayment(db, new Fake(), input, on);
  assert.ok(!r.ok && r.code === 'refused' && r.message === 'Boutique introuvable.');
});
test('boutique officielle : le refus de la base est renvoyé tel quel', async () => {
  const f = fakeDb({}, new UserFacingError('La boutique officielle Ezial est déjà toujours Ezial Plus.'));
  const r = await initiateSubscriptionPayment(f.db, new Fake(), input, on);
  assert.ok(!r.ok && r.code === 'refused' && /déjà toujours Ezial Plus/.test(r.message));
});
test('Orange refuse : tentative close si définitif, gardée si passager', async () => {
  const a = new Fake(); a.result = { ok: false, retryable: false, error: 'refusé' };
  let f = fakeDb(); let r = await initiateSubscriptionPayment(f.db, a, input, on);
  assert.ok(!r.ok && r.code === 'provider_error'); assert.deepEqual(f.calls, ['create', 'fail']);
  a.result = { ok: false, retryable: true, error: 'réseau' };
  f = fakeDb(); r = await initiateSubscriptionPayment(f.db, a, input, on); assert.deepEqual(f.calls, ['create']);
});
test('webhook et rapprochement : une tentative d\'abonnement est vérifiée par la fonction d\'abonnement', async () => {
  const seen: string[] = [];
  const wdb = {
    recordEvent: () => Promise.resolve({ new: true, id: 'ev', processed: false }), markEventProcessed: () => Promise.resolve(),
    findTransactionByReference: () => Promise.resolve({ id: ATT, amount: 6000, status: 'pending', kind: 'subscription' as const }),
    confirm: () => Promise.reject(new Error('non')), fail: () => Promise.reject(new Error('non')),
    recordVerification: (_i: string, _s: string, _a: number | null, _p: string | null, kind?: string) => { seen.push(`w:${kind}`); return Promise.resolve('confirm:confirmed'); },
  } as unknown as WebhookDb;
  const res = await handleCollectionWebhook(wdb, new Fake(), '{}', {}, quiet);
  assert.equal(res.status, 200); assert.deepEqual(seen, ['w:subscription']);
  const rdb: ReconcileDb = {
    candidates: () => Promise.resolve([{ transaction_id: ATT, order_id: null, kind: 'subscription', reference: ATT, status: 'pending', expires_at: null, created_at: new Date().toISOString(), check_count: 0 },
      { transaction_id: SHOP, order_id: USER, reference: SHOP, status: 'pending', expires_at: null, created_at: new Date().toISOString(), check_count: 0 }]),
    recordVerification: (_i, _s, _a, _p, kind) => { seen.push(`r:${kind}`); return Promise.resolve('ok'); },
  };
  const fa = new Fake(); (fa as unknown as { getPaymentStatuses: unknown }).getPaymentStatuses = (refs: string[]) => Promise.resolve(new Map(refs.map((x) => [x, { status: 'confirmed', amount: 6000 } as PaymentStatusResult])));
  await reconcileCollections(rdb, fa, quiet);
  assert.deepEqual(seen.slice(1), ['r:subscription', 'r:undefined']);
});

test('abonnement par Wave : ouvert avec le même interrupteur que les commandes (panne du 30 déc. 2026)', async () => {
  // Réglages réels de production : aucune colonne « wave_enabled ».
  const prod = { collections_enabled: true, orange_money_enabled: true };
  assert.equal(subscriptionProviderOpen(prod, 'wave'), true);
  assert.equal(subscriptionProviderOpen(prod, 'orange_money'), true);
  assert.equal(subscriptionProviderOpen({ ...prod, collections_enabled: false }, 'wave'), false);
  assert.equal(subscriptionProviderOpen(null, 'wave'), false);
  const { readFileSync } = await import('node:fs');
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../../subscription-payment-initiate/index.ts'), /subscriptionProviderOpen\(/);
  // Notification de Wave perdue : l'abonnement est vérifié chaque minute, comme les commandes.
  assert.match(read('../../wave-reconcile/index.ts'), /subscription_payments_reconcile_candidates', \{ p_limit: 10, p_provider: 'wave' \}/);
});

// Tests du versement Orange Money (Cash-In) — aucun appel réseau. Lancer : node --test supabase/functions/_shared/payments/orange-money-payout.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, privateDecrypt, constants } from 'node:crypto';
import { OrangeMoneyDisbursement, encryptPin, extractPublicKey, normalizeSnMsisdn, payoutReference, toPublicKeyPem } from './orange-money-payout.ts';
import type { FetchLike } from './orange-money.ts';
import { runPayouts } from './core.ts';
import type { Adapters, PayoutDb, PayoutRow } from './core.ts';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const KEY_B64 = publicKey.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
const ENV = {
  PAYMENTS_ENVIRONMENT: 'production', ORANGE_MONEY_PAYOUT_ENABLED: 'true',
  ORANGE_MONEY_CLIENT_ID: 'cid', ORANGE_MONEY_CLIENT_SECRET: 'csecret',
  ORANGE_MONEY_PAYOUT_MSISDN: '771112233', ORANGE_MONEY_PAYOUT_PIN: '4321',
};
const REQ = { payoutId: 'p1', idempotencyKey: 'payout_shop_2026-12-12', amount: 5000, currency: 'XOF' as const, recipientPhone: '+221 78 123 45 67' };

type Route = (url: string, init: { method: string; body?: string }) => { status: number; body: unknown } | 'throw';
function fakeFetch(route: Route) {
  const calls: Array<{ method: string; url: string; body?: string }> = [];
  const f: FetchLike = (url, init) => {
    calls.push({ method: init.method, url, body: init.body });
    const r = route(url, init);
    if (r === 'throw') return Promise.reject(new Error('socket hang up vers 771234567'));
    return Promise.resolve({ status: r.status, text: () => Promise.resolve(JSON.stringify(r.body)) });
  };
  return { f, calls };
}
const base = (cashin: { status: number; body: unknown } | 'throw', extra?: Route): Route => (url, init) => {
  if (url.endsWith('/oauth/v1/token')) return { status: 200, body: { access_token: 'tok', expires_in: 3600 } };
  if (url.endsWith('/api/account/v1/publicKeys')) return { status: 200, body: { publicKey: KEY_B64 } };
  if (extra) { const r = extra(url, init); if (r) return r; }
  if (url.endsWith('/api/eWallet/v1/cashins')) return cashin;
  return { status: 404, body: {} };
};
const sent = (calls: Array<{ method: string; url: string }>) => calls.filter((c) => c.url.endsWith('/cashins')).length;

test('éteint par défaut : sans interrupteur ni secrets, rien n\'est prêt et rien n\'est appelé', async () => {
  for (const env of [{}, { ...ENV, ORANGE_MONEY_PAYOUT_ENABLED: 'false' }, { ...ENV, ORANGE_MONEY_PAYOUT_PIN: '' }, { ...ENV, ORANGE_MONEY_PAYOUT_MSISDN: '12' }]) {
    const { f, calls } = fakeFetch(base({ status: 200, body: {} }));
    const a = new OrangeMoneyDisbursement('production', env, f);
    assert.equal(a.status().ready, false);
    const r = await a.sendPayout(REQ);
    assert.equal(r.outcome, 'retryable_before_send');
    assert.equal(calls.length, 0);
    assert.ok(!JSON.stringify(a.status()).includes('4321'));
  }
});

test('outils : numéro, référence, clé et chiffrement du PIN (relu avec la clé privée)', async () => {
  assert.equal(normalizeSnMsisdn('+221 78 123 45 67'), '781234567');
  assert.equal(normalizeSnMsisdn('00221771234567'), '771234567');
  assert.equal(normalizeSnMsisdn('771234567'), '771234567');
  for (const bad of ['', '12345', '+33612345678', '671234567', '77123456', '7712345678']) assert.equal(normalizeSnMsisdn(bad), null, bad);
  const r1 = await payoutReference('payout_a'); const r2 = await payoutReference('payout_a'); const r3 = await payoutReference('payout_b');
  assert.equal(r1, r2); assert.notEqual(r1, r3); assert.ok(r1.length <= 50 && r1.startsWith('ezp-'));
  assert.equal(extractPublicKey({ publicKey: KEY_B64 }), KEY_B64);
  assert.equal(extractPublicKey([{ id: 1, key: KEY_B64 }]), KEY_B64);
  assert.equal(extractPublicKey({ x: 'court' }), null);
  assert.ok(toPublicKeyPem(KEY_B64).startsWith('-----BEGIN PUBLIC KEY-----'));
  const enc = encryptPin('4321', KEY_B64);
  assert.equal(enc.length, 344);
  assert.equal(privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(enc, 'base64')).toString(), '4321');
  const oaep = encryptPin('4321', publicKey, 'oaep');
  assert.equal(privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }, Buffer.from(oaep, 'base64')).toString(), '4321');
});

test('versement accepté : corps conforme à la documentation, PIN chiffré, jamais en clair', async () => {
  const { f, calls } = fakeFetch(base({ status: 200, body: { status: 'SUCCESS', transactionId: 'CI220928.1029.C58502', reference: 'x' } }));
  const a = new OrangeMoneyDisbursement('production', ENV, f);
  assert.equal(a.status().ready, true);
  const r = await a.sendPayout(REQ);
  assert.deepEqual(r, { outcome: 'accepted', providerReference: 'CI220928.1029.C58502' });
  const call = calls.find((c) => c.url.endsWith('/cashins'))!;
  assert.equal(call.url, 'https://api.orange-sonatel.com/api/eWallet/v1/cashins');
  const body = JSON.parse(call.body!);
  assert.deepEqual(body.customer, { idType: 'MSISDN', id: '781234567' });
  assert.equal(body.partner.id, '771112233'); assert.equal(body.partner.idType, 'MSISDN');
  assert.deepEqual(body.amount, { value: 5000, unit: 'XOF' });
  assert.equal(body.reference, await payoutReference(REQ.idempotencyKey)); assert.ok(body.reference.length <= 50);
  assert.equal(privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_PADDING }, Buffer.from(body.partner.encryptedPinCode, 'base64')).toString(), '4321');
  assert.ok(!call.body!.includes('"4321"') && !JSON.stringify(calls).includes('csecret'.repeat(2)));
  // « PENDING » est aussi une demande acceptée (le rapprochement confirmera) ; sans identifiant, la référence Ezial sert.
  const p = new OrangeMoneyDisbursement('production', ENV, fakeFetch(base({ status: 200, body: { status: 'PENDING' } })).f);
  const rp = await p.sendPayout(REQ);
  assert.ok(rp.outcome === 'accepted' && rp.providerReference.startsWith('ezp-'));
});

test('contrôles locaux : plafond, montant, bénéficiaire, compte payeur — rien n\'est envoyé', async () => {
  const { f, calls } = fakeFetch(base({ status: 200, body: {} }));
  const a = new OrangeMoneyDisbursement('production', { ...ENV, ORANGE_MONEY_PAYOUT_MAX_FCFA: '10000' }, f);
  for (const bad of [{ ...REQ, amount: 10001 }, { ...REQ, amount: 0 }, { ...REQ, amount: 12.5 }, { ...REQ, recipientPhone: '+33612345678' }, { ...REQ, recipientPhone: '771112233' }]) {
    assert.equal((await a.sendPayout(bad)).outcome, 'rejected');
  }
  assert.equal(calls.length, 0);
  assert.equal((await a.sendPayout({ ...REQ, amount: 10000 })).outcome === 'rejected', false);
  const d = new OrangeMoneyDisbursement('production', ENV, fakeFetch(base({ status: 200, body: { status: 'SUCCESS', transactionId: 'T1' } })).f);
  assert.equal((await d.sendPayout({ ...REQ, amount: 100001 })).outcome, 'rejected'); // plafond par défaut 100 000
});

test('résultats : refus certain, incertain, non traité', async () => {
  const run = async (cashin: { status: number; body: unknown } | 'throw') => {
    const { f, calls } = fakeFetch(base(cashin));
    const r = await new OrangeMoneyDisbursement('production', ENV, f).sendPayout(REQ);
    return { r, n: sent(calls) };
  };
  let x = await run({ status: 400, body: { code: '2020', detail: 'Balance insufficient' } }); assert.equal(x.r.outcome, 'rejected'); assert.equal(x.n, 1);
  x = await run({ status: 400, body: { code: '2000', detail: 'Customer account does not exist' } }); assert.equal(x.r.outcome, 'rejected');
  x = await run({ status: 200, body: { status: 'FAILED' } }); assert.equal(x.r.outcome, 'rejected');
  x = await run('throw'); assert.equal(x.r.outcome, 'uncertain'); assert.equal(x.n, 1);
  assert.ok(x.r.outcome === 'uncertain' && !x.r.error.includes('771234567'), 'numéro masqué dans l\'erreur');
  x = await run({ status: 500, body: { code: '51' } }); assert.equal(x.r.outcome, 'uncertain'); assert.equal(x.n, 1);
  x = await run({ status: 500, body: { code: '50' } }); assert.equal(x.r.outcome, 'uncertain');
  x = await run({ status: 200, body: 'illisible' }); assert.equal(x.r.outcome, 'uncertain');
  for (const status of [401, 403, 404, 405, 429]) { x = await run({ status, body: { code: '11' } }); assert.equal(x.r.outcome, 'retryable_before_send', String(status)); }
  x = await run({ status: 503, body: { code: '5' } }); assert.equal(x.r.outcome, 'retryable_before_send');
});

test('clé publique révoquée (4003) : une seule nouvelle tentative avec une nouvelle clé, jamais deux envois acceptés', async () => {
  let keyCalls = 0; let cashins = 0;
  const { f } = fakeFetch((url) => {
    if (url.endsWith('/oauth/v1/token')) return { status: 200, body: { access_token: 'tok', expires_in: 3600 } };
    if (url.endsWith('/publicKeys')) { keyCalls++; return { status: 200, body: { publicKey: KEY_B64 } }; }
    cashins++;
    return cashins === 1 ? { status: 400, body: { code: '4003' } } : { status: 200, body: { status: 'SUCCESS', transactionId: 'CI1' } };
  });
  const r = await new OrangeMoneyDisbursement('production', ENV, f).sendPayout(REQ);
  assert.equal(r.outcome, 'accepted'); assert.equal(keyCalls, 2); assert.equal(cashins, 2);
  cashins = 0;
  const { f: f2 } = fakeFetch((url) => url.endsWith('/oauth/v1/token') ? { status: 200, body: { access_token: 't', expires_in: 3600 } } : url.endsWith('/publicKeys') ? { status: 200, body: { publicKey: KEY_B64 } } : (cashins++, { status: 400, body: { code: '4003' } }));
  assert.equal((await new OrangeMoneyDisbursement('production', ENV, f2).sendPayout(REQ)).outcome, 'retryable_before_send');
  assert.equal(cashins, 2);
});

test('jeton ou clé publique indisponibles : rien n\'est envoyé, on réessaiera', async () => {
  let f = fakeFetch((url) => url.endsWith('/oauth/v1/token') ? { status: 401, body: {} } : { status: 200, body: {} });
  assert.equal((await new OrangeMoneyDisbursement('production', ENV, f.f).sendPayout(REQ)).outcome, 'retryable_before_send'); assert.equal(sent(f.calls), 0);
  f = fakeFetch((url) => url.endsWith('/oauth/v1/token') ? { status: 200, body: { access_token: 't', expires_in: 3600 } } : url.endsWith('/publicKeys') ? { status: 200, body: { nope: 1 } } : { status: 200, body: {} });
  assert.equal((await new OrangeMoneyDisbursement('production', ENV, f.f).sendPayout(REQ)).outcome, 'retryable_before_send'); assert.equal(sent(f.calls), 0);
  f = fakeFetch((url) => url.endsWith('/oauth/v1/token') ? { status: 200, body: { access_token: 't', expires_in: 3600 } } : url.endsWith('/publicKeys') ? { status: 200, body: { publicKey: 'AAAA'.repeat(80) } } : { status: 200, body: {} });
  assert.equal((await new OrangeMoneyDisbursement('production', ENV, f.f).sendPayout(REQ)).outcome, 'retryable_before_send'); assert.equal(sent(f.calls), 0);
});

test('vérification du statut : par identifiant Orange, puis par référence ; jamais de conclusion sans réponse d\'Orange', async () => {
  const a = (route: Route) => new OrangeMoneyDisbursement('production', ENV, fakeFetch(base({ status: 200, body: {} }, route)).f);
  const byId = (status: string) => a((url) => url.includes('/transactions/CI220928.1029.C58502/status') ? { status: 200, body: { status } } : undefined as never);
  assert.deepEqual(await byId('SUCCESS').getPayoutStatus({ providerReference: 'CI220928.1029.C58502', idempotencyKey: 'k' }), { status: 'succeeded', providerReference: 'CI220928.1029.C58502' });
  for (const [s, e] of [['FAILED', 'failed'], ['REJECTED', 'failed'], ['CANCELLED', 'failed'], ['PENDING', 'pending'], ['ACCEPTED', 'pending'], ['BIZARRE', 'pending']] as const) {
    const r = await byId(s).getPayoutStatus({ providerReference: 'CI220928.1029.C58502', idempotencyKey: 'k' });
    assert.ok('status' in r && r.status === e, s);
  }
  // Sans identifiant (ou référence Ezial) : recherche par référence dérivée de la clé d'idempotence.
  const ref = await payoutReference('payout_x');
  const search = (list: unknown) => a((url) => url.includes('/api/eWallet/v1/transactions?') && url.includes(ref) && url.includes('type=CASHIN') ? { status: 200, body: list } : undefined as never);
  let r = await search([]).getPayoutStatus({ providerReference: null, idempotencyKey: 'payout_x' }); assert.deepEqual(r, { status: 'not_found' });
  r = await search({ content: [{ reference: ref, status: 'SUCCESS', transactionId: 'CI9' }] }).getPayoutStatus({ providerReference: 'ezp-abc', idempotencyKey: 'payout_x' }); assert.deepEqual(r, { status: 'succeeded', providerReference: 'CI9' });
  r = await search([{ reference: ref, status: 'FAILED', transactionId: 'CI8' }, { reference: ref, status: 'PENDING', transactionId: 'CI7' }]).getPayoutStatus({ providerReference: null, idempotencyKey: 'payout_x' }); assert.deepEqual(r, { status: 'pending', providerReference: 'CI7' });
  r = await search([{ reference: ref, status: 'FAILED', transactionId: 'CI8' }]).getPayoutStatus({ providerReference: null, idempotencyKey: 'payout_x' }); assert.deepEqual(r, { status: 'failed', providerReference: 'CI8' });
  r = await search([{ reference: 'autre', status: 'SUCCESS', transactionId: 'CI0' }]).getPayoutStatus({ providerReference: null, idempotencyKey: 'payout_x' }); assert.deepEqual(r, { status: 'not_found' });
  // Erreurs : jamais « échec » sur une erreur de lecture.
  const bad = new OrangeMoneyDisbursement('production', ENV, fakeFetch(base({ status: 200, body: {} }, (url) => url.includes('/transactions') ? { status: 503, body: {} } : undefined as never)).f);
  assert.ok('error' in (await bad.getPayoutStatus({ providerReference: null, idempotencyKey: 'k' })));
  const net = new OrangeMoneyDisbursement('production', ENV, fakeFetch(base({ status: 200, body: {} }, (url) => url.includes('/transactions') ? 'throw' : undefined as never)).f);
  assert.ok('error' in (await net.getPayoutStatus({ providerReference: null, idempotencyKey: 'k' })));
});

test('intégration avec runPayouts : accepté puis confirmé ; incertain jamais renvoyé ; interrupteur éteint = aucun appel', async () => {
  const row = (id: string): PayoutRow => ({ id, shop_id: 's', provider: 'orange_money', recipient_phone: '+221781234567', amount: 5000, status: 'processing', idempotency_key: `payout_${id}`, provider_reference: null } as unknown as PayoutRow);
  const mk = (cashin: { status: number; body: unknown } | 'throw', enabled = true) => {
    const results: Array<[string, string]> = [];
    const db = {
      recordStatus: () => Promise.resolve(), toReconcile: () => Promise.resolve([]), prepareDue: () => Promise.resolve(0), claimBatch: () => Promise.resolve([row('a')]),
      recordPayoutResult: (_id: string, outcome: string) => { results.push([outcome, '']); return Promise.resolve('ok'); },
    } as unknown as PayoutDb;
    const ff = fakeFetch(base(cashin, (url) => url.includes('/status') ? { status: 200, body: { status: 'SUCCESS' } } : undefined as never));
    const ad = new OrangeMoneyDisbursement('production', ENV, ff.f);
    const adapters = { collection: { wave: { status: () => ({ ready: false }) }, orange_money: { status: () => ({ ready: false }) } }, disbursement: { wave: { status: () => ({ ready: false }) }, orange_money: ad } } as unknown as Adapters;
    return { run: () => runPayouts(db, adapters, { payouts_enabled: enabled, collections_enabled: false } as never, { log: () => {} }), results, calls: ff.calls };
  };
  let m = mk({ status: 200, body: { status: 'PENDING', transactionId: 'CI0000000001' } });
  await m.run();
  assert.deepEqual(m.results.map((r) => r[0]), ['unknown', 'succeeded']);
  m = mk('throw'); await m.run();
  assert.deepEqual(m.results.map((r) => r[0]), ['unknown']); assert.equal(sent(m.calls), 1);
  m = mk({ status: 400, body: { code: '2020' } }); await m.run(); assert.deepEqual(m.results.map((r) => r[0]), ['failed']);
  m = mk({ status: 200, body: { status: 'SUCCESS' } }, false); await m.run(); assert.equal(m.calls.length, 0); assert.equal(m.results.length, 0);
});

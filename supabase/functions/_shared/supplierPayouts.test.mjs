import test from 'node:test';
import assert from 'node:assert/strict';
import { runSupplierPayouts } from './supplierPayouts.ts';

function fakeDb(claimRows = [], reconcileRows = []) {
  const calls = { complete: [], resolve: [], ready: [] };
  return { calls, db: {
    claim: async (providers) => claimRows.filter((r) => providers.includes(r.provider)),
    complete: async (...a) => { calls.complete.push(a); return 'ok'; },
    toReconcile: async () => reconcileRows,
    resolve: async (...a) => { calls.resolve.push(a); return 'ok'; },
    recordReady: async (...a) => { calls.ready.push(a); },
  } };
}
const adapter = (ready, send, status) => ({ provider: 'orange_money', status: () => ({ configured: ready, ready }), getBalance: async () => ({ ok: true, available: 1 }), sendPayout: send ?? (async () => ({ outcome: 'accepted', providerReference: 'R1' })), getPayoutStatus: status ?? (async () => ({ status: 'pending' })) });
const row = { id: 'p1', provider: 'orange_money', amount: 25000, recipient_phone: '+221771112233', idempotency_key: 'k1' };

test('aucun adaptateur prêt : rien n\'est réservé ni envoyé', async () => {
  const { db, calls } = fakeDb([row]);
  const s = await runSupplierPayouts(db, { orange_money: adapter(false), wave: adapter(false) });
  assert.equal(s.sent, 0); assert.deepEqual(calls.complete, []); assert.equal(calls.ready[0][0], false);
});

test('envoi accepté : reste à confirmer (jamais « payé » ici)', async () => {
  const { db, calls } = fakeDb([row]);
  const s = await runSupplierPayouts(db, { orange_money: adapter(true), wave: adapter(false) });
  assert.equal(s.sent, 1); assert.deepEqual(calls.complete[0].slice(0, 3), ['p1', 'accepted', 'R1']); assert.deepEqual(calls.resolve, []);
});

test('exception pendant l\'envoi : incertain, jamais renvoyé', async () => {
  let n = 0;
  const { db, calls } = fakeDb([row]);
  const s = await runSupplierPayouts(db, { orange_money: adapter(true, async () => { n++; throw new Error('réseau'); }), wave: adapter(false) });
  assert.equal(n, 1); assert.equal(s.uncertain, 1); assert.equal(calls.complete[0][1], 'uncertain');
});

test('refus, erreur avant envoi, incertain', async () => {
  for (const [res, expected] of [[{ outcome: 'rejected', error: 'x' }, 'rejected'], [{ outcome: 'retryable_before_send', error: 'x' }, 'retryable_before_send'], [{ outcome: 'uncertain', error: 'x' }, 'uncertain']]) {
    const { db, calls } = fakeDb([row]);
    await runSupplierPayouts(db, { orange_money: adapter(true, async () => res), wave: adapter(false) });
    assert.equal(calls.complete[0][1], expected);
  }
});

test('Wave non prêt : un versement Wave n\'est jamais réservé', async () => {
  const { db, calls } = fakeDb([{ ...row, provider: 'wave' }]);
  await runSupplierPayouts(db, { orange_money: adapter(true), wave: adapter(false) });
  assert.deepEqual(calls.complete, []);
});

test('bénéficiaire manquant : refus sans appel au fournisseur de paiement', async () => {
  let called = false;
  const { db, calls } = fakeDb([{ ...row, recipient_phone: null }]);
  await runSupplierPayouts(db, { orange_money: adapter(true, async () => { called = true; return { outcome: 'accepted', providerReference: 'x' }; }), wave: adapter(false) });
  assert.equal(called, false); assert.equal(calls.complete[0][1], 'rejected');
});

test('rapprochement : seul succès ou échec confirmé change l\'état', async () => {
  for (const [st, resolves] of [['pending', 0], ['not_found', 0], ['succeeded', 1], ['failed', 1]]) {
    const { db, calls } = fakeDb([], [{ ...row, provider_reference: 'R1' }]);
    await runSupplierPayouts(db, { orange_money: adapter(true, null, async () => ({ status: st, providerReference: 'R1' })), wave: adapter(false) });
    assert.equal(calls.resolve.length, resolves, st);
  }
  const { db, calls } = fakeDb([], [row]);
  await runSupplierPayouts(db, { orange_money: adapter(true, null, async () => ({ error: 'indisponible' })), wave: adapter(false) });
  assert.equal(calls.resolve.length, 0);
});

test('remboursement client : même moteur, motif « Remboursement Ezial », clé et numéro du client', async () => {
  const seen = [];
  const send = async (r) => { seen.push(r); return { outcome: 'accepted', providerReference: 'pt-1' }; };
  for (const opts of [{ reason: 'Remboursement Ezial' }, {}]) {
    const { db } = fakeDb([{ ...row, idempotency_key: 'refund:shop_cancellation:x:1' }]);
    await runSupplierPayouts(db, { orange_money: adapter(true, send), wave: adapter(false) }, opts);
  }
  assert.deepEqual(seen.map((r) => r.reason), ['Remboursement Ezial', 'Paiement fournisseur Ezial']);
  assert.equal(seen[0].idempotencyKey, 'refund:shop_cancellation:x:1');
  assert.equal(seen[0].recipientPhone, row.recipient_phone);
});

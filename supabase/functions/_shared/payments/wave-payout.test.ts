// Tests de l'adaptateur Wave Payout, des retraits livreurs et des reversements avec un FAUX serveur Wave :
// aucun appel réseau, aucun transfert réel, aucune clé réelle (valeurs fictives).
// Lancer : node --experimental-strip-types --test supabase/functions/_shared/payments/wave-payout.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { WaveDisbursement, toE164Sn, mapWavePayoutStatus } from './wave-payout.ts';
import { createAdapters, runPayouts } from './core.ts';
import type { PayoutDb, PayoutOutcome, PayoutRow } from './core.ts';
import { runDriverWithdrawals, runReversals } from './walletPayouts.ts';
import type { WithdrawalDb, WithdrawalOutcome, WithdrawalRow } from './walletPayouts.ts';
import type { FetchLike } from './orange-money.ts';

const KEY = 'wave_sn_test_CLEPAYOUTFICTIVE0123';
const PROD = 'wave_sn_prod_CLEPAYOUTFICTIVE0123';
const SIGN = 'wave_sn_AKS_SIGNATUREFICTIVE00001';
const ENV = { WAVE_PAYOUT_ENABLED: 'true', WAVE_PAYOUT_API_KEY: KEY };
const NOW = Date.parse('2026-12-16T10:00:00Z');
const now = () => NOW;

type Req = { method: string; url: string; headers: Record<string, string>; body?: string };
type Forced = { status: number; body?: unknown } | 'network' | 'network-after';

/** Faux Wave qui RESPECTE l'idempotence documentée : une clé = au plus un transfert. */
class FakeWave {
  requests: Req[] = [];
  transfers: { key: string; amount: string; mobile: string; id: string }[] = [];
  byKey = new Map<string, Record<string, unknown>>();
  forced: Forced[] = [];
  outcome: 'succeeded' | 'processing' | { failed: string } = 'succeeded';
  reverse: { status: number; body?: unknown } = { status: 200 };
  fetch: FetchLike = async (url, init) => {
    this.requests.push({ method: init.method, url, headers: init.headers, body: init.body });
    const u = new URL(url);
    const f = this.forced.shift();
    if (f === 'network') throw new Error(`délai dépassé (${KEY})`);
    if (f && f !== 'network-after') return resp(f.status, f.body);
    let out: Response;
    if (init.method === 'POST' && u.pathname === '/v1/payout') {
      const key = init.headers['Idempotency-Key'];
      if (!key) return resp(400, { code: 'request-validation-error', message: 'An Idempotency-Key header is required' });
      const body = JSON.parse(init.body ?? '{}');
      let p = this.byKey.get(key);
      if (p && (p.receive_amount !== body.receive_amount || p.mobile !== body.mobile)) return resp(400, { code: 'idempotency-mismatch', message: 'x' });
      if (!p) {
        const id = `pt-${(this.byKey.size + 1).toString().padStart(4, '0')}abc`;
        const failed = typeof this.outcome === 'object';
        p = { id, currency: 'XOF', receive_amount: body.receive_amount, fee: '90', mobile: body.mobile, client_reference: body.client_reference,
          payment_reason: body.payment_reason, status: failed ? 'failed' : this.outcome, timestamp: '2026-12-16T10:00:00Z',
          ...(failed ? { payout_error: { error_code: (this.outcome as { failed: string }).failed, error_message: '…' } } : {}) };
        this.byKey.set(key, p);
        if (!failed) this.transfers.push({ key, amount: body.receive_amount, mobile: body.mobile, id });
      }
      out = resp(200, p);
    } else if (init.method === 'GET' && u.pathname === '/v1/payouts/search') {
      const ref = u.searchParams.get('client_reference');
      out = resp(200, { result: [...this.byKey.values()].filter((p) => p.client_reference === ref) });
    } else if (init.method === 'GET' && u.pathname.startsWith('/v1/payout/')) {
      const p = [...this.byKey.values()].find((x) => x.id === u.pathname.split('/')[3]);
      out = p ? resp(200, p) : resp(404, { code: 'not-found', message: 'x' });
    } else if (init.method === 'POST' && /\/reverse$/.test(u.pathname)) {
      out = resp(this.reverse.status, this.reverse.body);
    } else out = resp(404, { code: 'not-found' });
    if (f === 'network-after') throw new Error('réponse perdue'); // Wave a exécuté, la réponse ne revient pas
    return out;
  };
}
function resp(status: number, body?: unknown): Response {
  return new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
const adapter = (w: FakeWave, env: Record<string, string> = ENV, envName: 'sandbox' | 'production' = 'sandbox') => new WaveDisbursement(envName, env, w.fetch, now);
const req = (over: Partial<{ amount: number; phone: string; key: string }> = {}) => ({
  payoutId: 'p1', idempotencyKey: over.key ?? 'payout_os_1_wave_2026-12-16', amount: over.amount ?? 9000, currency: 'XOF' as const,
  recipientPhone: over.phone ?? '77 123 45 67', reason: 'Versement Ezial pour la commande prête EZI-261216',
});

test('éteint par défaut : sans WAVE_PAYOUT_ENABLED=true ou avec une clé du mauvais mode, aucun appel', async () => {
  const w = new FakeWave();
  for (const a of [adapter(w, { WAVE_PAYOUT_API_KEY: KEY }), adapter(w, { WAVE_PAYOUT_ENABLED: 'true' }), adapter(w, ENV, 'production'), adapter(w, { ...ENV, WAVE_PAYOUT_API_KEY: PROD })]) {
    assert.equal(a.status().ready, false);
    assert.equal((await a.sendPayout(req())).outcome, 'retryable_before_send');
    assert.ok('error' in (await a.getPayoutStatus({ providerReference: null, idempotencyKey: 'k' })));
  }
  assert.equal(adapter(w, { ...ENV, WAVE_PAYOUT_API_KEY: PROD }, 'production').status().ready, true);
  assert.equal(w.requests.length, 0);
  assert.equal(createAdapters({}).disbursement.wave.status().ready, false);
});

test('envoi conforme à la doc : POST /v1/payout, Idempotency-Key, montant en chaîne, mobile E.164, motif ≤ 40', async () => {
  const w = new FakeWave();
  const r = await adapter(w, { ...ENV, WAVE_PAYOUT_SIGNING_SECRET: SIGN }).sendPayout(req());
  assert.deepEqual(r, { outcome: 'accepted', providerReference: 'pt-0001abc', fee: 90 });
  const q = w.requests[0];
  assert.equal(q.method, 'POST');
  assert.equal(q.url, 'https://api.wave.com/v1/payout');
  assert.equal(q.headers['Idempotency-Key'], 'payout_os_1_wave_2026-12-16');
  assert.equal(q.headers.Authorization, `Bearer ${KEY}`);
  const body = JSON.parse(q.body!);
  assert.deepEqual(Object.keys(body).sort(), ['client_reference', 'currency', 'mobile', 'payment_reason', 'receive_amount']);
  assert.equal(body.receive_amount, '9000');
  assert.equal(body.currency, 'XOF');
  assert.equal(body.mobile, '+221771234567');
  assert.equal(body.client_reference, 'payout_os_1_wave_2026-12-16');
  assert.ok(body.payment_reason.length <= 40);
  const t = Math.floor(NOW / 1000);
  assert.equal(q.headers['Wave-Signature'], `t=${t},v1=${createHmac('sha256', SIGN).update(String(t) + q.body).digest('hex')}`);
  // GET signé sur l'horodatage seul
  await adapter(w, { ...ENV, WAVE_PAYOUT_SIGNING_SECRET: SIGN }).getPayoutStatus({ providerReference: 'pt-0001abc', idempotencyKey: 'x' });
  assert.equal(w.requests[1].headers['Wave-Signature'], `t=${t},v1=${createHmac('sha256', SIGN).update(String(t)).digest('hex')}`);
});

test('numéros : normalisation +221 ; numéro ou montant invalide refusé sans appel', async () => {
  assert.equal(toE164Sn('00221 77 123 45 67'), '+221771234567');
  assert.equal(toE164Sn('221771234567'), '+221771234567');
  assert.equal(toE164Sn('+33612345678'), null);
  const w = new FakeWave();
  const a = adapter(w);
  assert.equal((await a.sendPayout(req({ phone: '12345' }))).outcome, 'rejected');
  assert.equal((await a.sendPayout(req({ amount: 0 }))).outcome, 'rejected');
  assert.equal((await a.sendPayout(req({ amount: 10.5 }))).outcome, 'rejected');
  assert.equal(w.requests.length, 0);
});

test('erreurs : 5xx / 408 / 429 / réseau / idempotency-mismatch = incertain ; 401/403 = rien envoyé ; validation et solde = définitif', async () => {
  const cases: [Forced, string][] = [
    [{ status: 500, body: { code: 'internal-server-error' } }, 'uncertain'],
    [{ status: 503, body: { code: 'service-unavailable' } }, 'uncertain'],
    [{ status: 408 }, 'uncertain'],
    [{ status: 429, body: { code: 'too-many-requests' } }, 'uncertain'],
    ['network', 'uncertain'],
    [{ status: 400, body: { code: 'idempotency-mismatch' } }, 'uncertain'],
    [{ status: 401, body: { code: 'invalid-signature' } }, 'retryable_before_send'],
    [{ status: 403, body: { error: { code: 'ip-not-allowed', httpcode: 403 } } }, 'retryable_before_send'],
    [{ status: 400, body: { code: 'request-validation-error', message: 'Invalid phone number.' } }, 'rejected'],
    [{ status: 400, body: { error_code: 'insufficient-funds' } }, 'rejected'],
    [{ status: 422, body: { code: 'recipient-account-blocked' } }, 'rejected'],
    [{ status: 400, body: { code: 'country-mismatch' } }, 'rejected'],
    [{ status: 200, body: { nonsense: true } }, 'uncertain'],
    [{ status: 200, body: { id: 'pt-9xyz', status: 'succeeded', receive_amount: '9001', client_reference: 'payout_os_1_wave_2026-12-16' } }, 'uncertain'],
  ];
  for (const [f, expected] of cases) {
    const w = new FakeWave(); w.forced = [f];
    const r = await adapter(w).sendPayout(req());
    assert.equal(r.outcome, expected, JSON.stringify(f));
    if ('error' in r) assert.ok(!r.error.includes(KEY) && !r.error.includes('771234567'), 'aucun secret ni numéro dans l’erreur');
  }
  for (const code of ['insufficient-funds', 'recipient-limit-exceeded', 'recipient-account-inactive', 'recipient-minor', 'currency-mismatch']) {
    const w = new FakeWave(); w.outcome = { failed: code };
    const r = await adapter(w).sendPayout(req());
    assert.equal(r.outcome, 'rejected');
    assert.equal((r as { code?: string }).code, code);
    assert.equal(w.transfers.length, 0);
  }
});

test('statut : lecture par id, recherche par client_reference, introuvable, reversé, doublon suspect', async () => {
  const w = new FakeWave(); w.outcome = 'processing';
  const a = adapter(w);
  await a.sendPayout(req());
  assert.deepEqual(await a.getPayoutStatus({ providerReference: 'pt-0001abc', idempotencyKey: 'x' }), { status: 'pending', providerReference: 'pt-0001abc', fee: 90, code: null });
  w.byKey.get('payout_os_1_wave_2026-12-16')!.status = 'succeeded';
  assert.equal((await a.getPayoutStatus({ providerReference: null, idempotencyKey: 'payout_os_1_wave_2026-12-16' }) as { status: string }).status, 'succeeded');
  assert.deepEqual(await a.getPayoutStatus({ providerReference: null, idempotencyKey: 'autre' }), { status: 'not_found' });
  assert.ok('error' in await a.getPayoutStatus({ providerReference: 'pt-inconnu', idempotencyKey: 'x' }), '404 sur un id connu : jamais « introuvable »');
  assert.equal(mapWavePayoutStatus('reversed'), 'reversed');
  w.byKey.set('copie', { ...w.byKey.get('payout_os_1_wave_2026-12-16')!, id: 'pt-0002abc' });
  assert.ok('error' in await a.getPayoutStatus({ providerReference: null, idempotencyKey: 'payout_os_1_wave_2026-12-16' }));
});

// ── Versements vendeurs de bout en bout (runPayouts + vrai adaptateur Wave + fausse base) ──
class FakePayoutDb implements PayoutDb {
  rows = new Map<string, PayoutRow>();
  results: { id: string; outcome: PayoutOutcome; ref: string | null; error: string | null }[] = [];
  async recordProviderStatus() {}
  async toReconcile() { return [...this.rows.values()].filter((r) => r.status === 'unknown').map((r) => ({ ...r })); }
  async prepareDue() { return 0; }
  async claimBatch() {
    const due = [...this.rows.values()].filter((r) => r.status === 'scheduled');
    for (const r of due) { r.status = 'processing'; r.attempts++; }
    return due.map((r) => ({ ...r }));
  }
  async recordPayoutResult(id: string, outcome: PayoutOutcome, ref: string | null, error: string | null) {
    const r = this.rows.get(id)!;
    this.results.push({ id, outcome, ref, error });
    if (['succeeded', 'failed', 'cancelled'].includes(r.status)) return r.status;
    r.status = outcome === 'retry' ? 'scheduled' : outcome === 'blocked' ? 'blocked' : outcome;
    if (ref) r.provider_reference = ref;
    return r.status;
  }
}
const sellerRow = (): PayoutRow => ({ id: 'sp1', shop_id: 's1', provider: 'wave', recipient_phone: '+221771234567', amount: 9000, status: 'scheduled', idempotency_key: 'payout_os_1_wave_2026-12-16', provider_reference: null, attempts: 0 });
const adaptersWith = (w: FakeWave) => ({ ...createAdapters({}), disbursement: { ...createAdapters({}).disbursement, wave: adapter(w) } });
const quiet = { log: () => {} };

test('vendeur : versement Wave réussi, une seule fois, même si le passage est rejoué', async () => {
  const w = new FakeWave(); const db = new FakePayoutDb(); db.rows.set('sp1', sellerRow());
  await runPayouts(db, adaptersWith(w), { collections_enabled: false, payouts_enabled: true }, quiet);
  assert.equal(db.rows.get('sp1')!.status, 'succeeded');
  await runPayouts(db, adaptersWith(w), { collections_enabled: false, payouts_enabled: true }, quiet);
  assert.equal(w.transfers.length, 1);
});

test('vendeur : succès chez Wave malgré une réponse perdue → incertain, puis rapproché en succès, aucun second transfert', async () => {
  const w = new FakeWave(); w.forced = ['network-after']; const db = new FakePayoutDb(); db.rows.set('sp1', sellerRow());
  await runPayouts(db, adaptersWith(w), { collections_enabled: false, payouts_enabled: true }, quiet);
  assert.equal(db.rows.get('sp1')!.status, 'unknown', 'jamais « échoué » sur une réponse perdue');
  await runPayouts(db, adaptersWith(w), { collections_enabled: false, payouts_enabled: true }, quiet);
  assert.equal(db.rows.get('sp1')!.status, 'succeeded');
  assert.equal(w.transfers.length, 1);
  assert.equal(w.requests.filter((r) => r.method === 'POST').length, 1, 'aucun nouvel envoi avant vérification');
});

test('vendeur : erreur réseau AVANT exécution → incertain, introuvable chez Wave → rejeu avec la MÊME clé et le MÊME contenu', async () => {
  const w = new FakeWave(); w.forced = ['network']; const db = new FakePayoutDb(); db.rows.set('sp1', sellerRow());
  const s = { collections_enabled: false, payouts_enabled: true };
  await runPayouts(db, adaptersWith(w), s, quiet);
  assert.equal(db.rows.get('sp1')!.status, 'unknown');
  await runPayouts(db, adaptersWith(w), s, quiet); // rapprochement : introuvable → retry (même clé) puis envoi
  assert.equal(db.rows.get('sp1')!.status, 'succeeded');
  const posts = w.requests.filter((r) => r.method === 'POST');
  assert.equal(posts.length, 2);
  assert.equal(posts[0].headers['Idempotency-Key'], posts[1].headers['Idempotency-Key']);
  assert.equal(posts[0].body, posts[1].body);
  assert.equal(w.transfers.length, 1);
});

test('vendeur : solde Wave insuffisant → échec enregistré (aucun transfert, administrateur alerté par la base)', async () => {
  const w = new FakeWave(); w.outcome = { failed: 'insufficient-funds' }; const db = new FakePayoutDb(); db.rows.set('sp1', sellerRow());
  await runPayouts(db, adaptersWith(w), { collections_enabled: false, payouts_enabled: true }, quiet);
  assert.equal(db.rows.get('sp1')!.status, 'failed');
  assert.match(db.results.at(-1)!.error ?? '', /insufficient-funds/);
  assert.equal(w.transfers.length, 0);
});

test('vendeur : versements désactivés → aucun appel à Wave', async () => {
  const w = new FakeWave(); const db = new FakePayoutDb(); db.rows.set('sp1', sellerRow());
  await runPayouts(db, adaptersWith(w), { collections_enabled: false, payouts_enabled: false }, quiet);
  assert.equal(w.requests.length, 0);
});

// ── Retraits livreurs ──
class FakeWithdrawalDb implements WithdrawalDb {
  rows = new Map<string, WithdrawalRow & { fee?: number | null }>();
  async toReconcile() { return [...this.rows.values()].filter((r) => r.status === 'unknown').map((r) => ({ ...r })); }
  async claim() {
    const due = [...this.rows.values()].filter((r) => r.status === 'requested');
    for (const r of due) r.status = 'processing';
    return due.map((r) => ({ ...r }));
  }
  async record(id: string, outcome: WithdrawalOutcome, ref: string | null, _e: string | null, fee: number | null) {
    const r = this.rows.get(id)!;
    if (['succeeded', 'failed'].includes(r.status)) return r.status;
    r.status = outcome === 'retry' ? 'requested' : outcome;
    if (ref) r.provider_reference = ref;
    if (fee !== null) r.fee = fee;
    return r.status;
  }
}
const wd = (): WithdrawalRow => ({ id: 'w1', amount: 5000, recipient_phone: '+221781112233', idempotency_key: 'driver-withdrawal:w1', provider_reference: null, status: 'requested' });

test('livreur : retrait réussi, frais Wave enregistrés, jamais deux fois', async () => {
  const w = new FakeWave(); const db = new FakeWithdrawalDb(); db.rows.set('w1', wd());
  const s = await runDriverWithdrawals(db, adapter(w));
  assert.equal(s.succeeded, 1);
  assert.equal(db.rows.get('w1')!.status, 'succeeded');
  assert.equal(db.rows.get('w1')!.fee, 90);
  await runDriverWithdrawals(db, adapter(w));
  assert.equal(w.transfers.length, 1);
  assert.equal(JSON.parse(w.requests[0].body!).receive_amount, '5000');
});

test('livreur : échec définitif → libéré ; incertain → réservation conservée et vérifiée avant tout renvoi', async () => {
  const w1 = new FakeWave(); w1.outcome = { failed: 'recipient-account-blocked' }; const db1 = new FakeWithdrawalDb(); db1.rows.set('w1', wd());
  await runDriverWithdrawals(db1, adapter(w1));
  assert.equal(db1.rows.get('w1')!.status, 'failed');
  const w2 = new FakeWave(); w2.forced = [{ status: 503, body: { code: 'service-unavailable' } }, { status: 503 }]; const db2 = new FakeWithdrawalDb(); db2.rows.set('w1', wd());
  await runDriverWithdrawals(db2, adapter(w2));
  assert.equal(db2.rows.get('w1')!.status, 'unknown');
  await runDriverWithdrawals(db2, adapter(w2)); // recherche en 503 : on attend, aucun envoi
  assert.equal(db2.rows.get('w1')!.status, 'unknown');
  assert.equal(w2.requests.filter((r) => r.method === 'POST').length, 1);
  await runDriverWithdrawals(db2, adapter(w2)); // introuvable → même clé → réussi
  assert.equal(db2.rows.get('w1')!.status, 'succeeded');
  assert.equal(w2.transfers.length, 1);
});

test('livreur : adaptateur éteint → rien n’est réservé ni envoyé', async () => {
  const w = new FakeWave(); const db = new FakeWithdrawalDb(); db.rows.set('w1', wd());
  const s = await runDriverWithdrawals(db, adapter(w, {}));
  assert.equal(s.ready, false);
  assert.equal(db.rows.get('w1')!.status, 'requested');
  assert.equal(w.requests.length, 0);
});

test('reversement : 200 = reversé ; fenêtre dépassée = échec ; 5xx = incertain ; jamais sans demande', async () => {
  const recorded: [string, string][] = [];
  const db = { toReverse: async () => [{ id: 'r1', provider_reference: 'pt-0001abc' }], recordReversal: async (id: string, o: string) => { recorded.push([id, o]); return o; } };
  const w = new FakeWave();
  await runReversals(db, adapter(w));
  w.reverse = { status: 400, body: { error_code: 'payout-reversal-time-limit-exceeded' } };
  await runReversals(db, adapter(w));
  w.reverse = { status: 503 };
  await runReversals(db, adapter(w));
  assert.deepEqual(recorded.map((r) => r[1]), ['reversed', 'failed', 'uncertain']);
  const rev = w.requests.filter((r) => r.url.endsWith('/reverse'));
  assert.equal(rev[0].headers['Idempotency-Key'], 'reverse-pt-0001abc');
  const empty: [string, string][] = [];
  await runReversals({ toReverse: async () => [], recordReversal: async (i, o) => { empty.push([i, o]); return o; } }, adapter(w));
  assert.equal(empty.length, 0);
});

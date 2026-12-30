import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAdminDriverWallets } from './adminDriverWalletCore.ts';
import { bonusInputError, parseDriverWallet } from './driverWalletCore.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('solde d’un livreur : payé, reste à payer, en cours ; réponse abîmée = zéro, jamais un montant inventé', () => {
  const [w] = parseAdminDriverWallets([{ driverId: 'p', due: 2835, inProgress: 0, paid: 3535, upcoming: 2577, earned: 6370,
    payments: [{ id: 'a', amount: 3535, status: 'succeeded', provider: 'wave', manual: true, at: '2026-12-28T20:00:00Z' }, { id: 'b', amount: 10, status: '??', provider: 'orange_money' }],
    deliveries: [{ orderId: 'o', orderNumber: 'EZI-261230-000127', neighborhood: 'Sud Foire', gain: 1558, deliveredAt: null }] }]);
  assert.equal(w.due + w.inProgress + w.paid, w.earned);
  assert.deepEqual(w.payments.map((p) => p.label), ['À la main · Effectué', 'Orange Money · En vérification']);
  assert.equal(w.deliveries[0].deliveredAt, null);
  assert.deepEqual(parseAdminDriverWallets(null), []);
  assert.equal(parseAdminDriverWallets([{ driverId: 'p', due: 'x' }])[0].due, 0);
});

test('base : lecture seule, réservée à l’administration, mêmes chiffres que le livreur', () => {
  const sql = read('../../docs/sql/admin-solde-livreurs.sql');
  assert.match(sql, /perform ezial_private\.assert_admin\(\);/);
  assert.match(sql, /ezial_private\.driver_wallet_numbers\(p\.id\)/);
  assert.match(sql, /revoke all on function [^;]+ from public, anon;/);
  assert.doesNotMatch(sql, /\b(insert into|update public|delete from)\b/i);
});

test('livreur : le contenu du sac et le prénom restent visibles jusqu’à la livraison (30 déc. 2026)', () => {
  const detail = read('../pro/pages/driver/DriverMissionDetail.tsx');
  assert.match(detail, /showItemsWhenDone=\{!allCollected\}/);
  assert.match(detail, /Dans le sac/);
  for (const page of ['DriverHome', 'DriverMissions']) assert.match(read(`../pro/pages/driver/${page}.tsx`), /<MissionBag /);
});

test('primes : montant borné, vues par le livreur, réservées à l’administration, jamais en double (30 déc. 2026)', () => {
  for (const bad of [null, 0, 99, 50_001, 10.5, NaN]) assert.ok(bonusInputError(bad));
  for (const ok of [100, 1000, 50_000]) assert.equal(bonusInputError(ok), null);
  assert.deepEqual(parseDriverWallet({ bonuses: [{ id: 'b', amount: 1000, note: 'Merci', at: '2026-12-30T18:00:00Z' }, null] }).bonuses, [{ id: 'b', amount: 1000, note: 'Merci', at: '2026-12-30T18:00:00Z' }]);
  assert.deepEqual(parseDriverWallet({}).bonuses, []); // base sans les primes : l'écran marche quand même
  const sql = read('../../docs/sql/livreur-primes.sql');
  assert.match(sql, /request_id uuid not null unique/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on public\.driver_bonuses from public, anon, authenticated;/);
  assert.equal(sql.match(/perform ezial_private\.assert_admin\(\);/g).length, 2);
  assert.match(read('../pro/pages/driver/DriverEarnings.tsx'), /Primes reçues/);
});

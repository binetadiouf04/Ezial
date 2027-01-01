import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasOpenTransfer, maxTransfer, parseAmountInput, parseOwnerWallet, transferError } from './ownerWalletCore.ts';

const raw = (over = {}) => ({ enabled: true, dailyMax: 100000, leftToday: 60000, sales: { amount: 135443, orders: 14 }, history: [],
  accounts: [{ provider: 'wave', phone: '+221700000000', balance: 94226, available: 77963, dueSuppliers: 7000, dueDrivers: 5131, dueShops: 0, dueDeliveries: 3199, dueRefunds: 0 }], ...over });
const f = (n) => `${n} F`;

test('mon solde : lecture, dus non nuls seulement, réponse illisible refusée', () => {
  const w = parseOwnerWallet(raw());
  assert.equal(w.sales, 135443);
  assert.deepEqual(w.accounts[0].due.map((d) => d.amount), [7000, 5131, 3199]);
  assert.equal(parseOwnerWallet(null), null);
  assert.equal(parseOwnerWallet({ accounts: [] }), null);
});
test('mon solde : jamais au-delà du disponible ni de la limite du jour', () => {
  const w = parseOwnerWallet(raw()); const a = w.accounts[0];
  assert.equal(maxTransfer(w, a), 60000);
  assert.equal(transferError(w, a, 60000, f), null);
  assert.match(transferError(w, a, 60001, f), /Limite du jour/);
  assert.match(transferError(w, a, 77964, f), /77963 F au maximum/);
  assert.match(transferError(w, a, 0, f), /montant/);
});
test('mon solde : éteint ou transfert en cours ou incertain → aucun nouveau transfert', () => {
  const off = parseOwnerWallet(raw({ enabled: false }));
  assert.match(transferError(off, off.accounts[0], 500, f), /pas encore/);
  for (const status of ['requested', 'processing', 'unknown', 'bizarre']) {
    const w = parseOwnerWallet(raw({ history: [{ id: 'x', provider: 'wave', amount: 500, status, at: '' }] }));
    assert.equal(hasOpenTransfer(w), true);
    assert.match(transferError(w, w.accounts[0], 500, f), /en cours/);
  }
});
test('mon solde : montant tapé', () => {
  assert.equal(parseAmountInput('15 000 F'), 15000);
  assert.equal(parseAmountInput('15.000'), 15000);
  assert.equal(parseAmountInput('-5'), null);
  assert.equal(parseAmountInput('12,5'), null);
});
test('mon solde : la base reste éteinte à l’installation, réservée à la propriétaire, et le site n’envoie jamais de numéro', () => {
  const sql = readFileSync(new URL('../../docs/sql/mon-solde.sql', import.meta.url), 'utf8');
  assert.match(sql, /transfers_enabled boolean not null default false/);
  assert.doesNotMatch(sql, /set transfers_enabled = true/);
  for (const fn of ['admin_owner_wallet', 'admin_owner_set_real_balance', 'admin_owner_transfer', 'admin_owner_transfer_resolve']) {
    const body = sql.slice(sql.indexOf(`function public.${fn}(`)).split('end $$;')[0];
    assert.match(body, /assert_owner\(\)/, fn);
  }
  assert.doesNotMatch(readFileSync(new URL('./supabaseOwnerWallet.ts', import.meta.url), 'utf8'), /p_phone/);
});

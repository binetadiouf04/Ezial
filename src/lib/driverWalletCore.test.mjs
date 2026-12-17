// Tests des gains et retraits Ezial Livreur (code pur).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDriverWallet, formatFcfa, maskPhone, withdrawalInputError, isOpenWithdrawal } from './driverWalletCore.ts';

const raw = {
  available: 7000, pendingGains: 1500, reserved: 0, withdrawn: 5000, earned: 12000, week: 3000, year: 12000,
  enabled: false, min: null, max: 50000, method: { phone: '+221771112233', provider: 'wave' }, pendingMethod: null,
  history: [{ id: 'a', amount: 5000, status: 'succeeded', phone: '+221771112233', createdAt: '2026-12-16T10:00:00Z', completedAt: '2026-12-16T11:00:00Z' }],
};

test('lecture de driver_wallet : valeurs réelles, jamais négatives, statut inconnu sécurisé', () => {
  const w = parseDriverWallet(raw);
  assert.equal(w.available, 7000);
  assert.equal(w.autoEnabled, false);
  assert.equal(w.max, 50000);
  assert.equal(w.min, null);
  assert.equal(w.phone, '+221771112233');
  assert.equal(w.history[0].status, 'succeeded');
  const bad = parseDriverWallet({ available: -5, history: [{ id: 'x', status: 'piraté', amount: '12' }, null, { amount: 3 }] });
  assert.equal(bad.available, 0);
  assert.equal(bad.history.length, 1);
  assert.equal(bad.history[0].status, 'unknown');
  assert.equal(parseDriverWallet(null).history.length, 0);
});

test('montants et numéros affichés', () => {
  assert.equal(formatFcfa(5000), '5 000 FCFA');
  assert.equal(formatFcfa(1234567), '1 234 567 FCFA');
  assert.equal(maskPhone('+221771112233'), '+221 77 ••• •• 33');
  assert.equal(maskPhone(null), '');
});

test('contrôles avant envoi (le serveur revérifie)', () => {
  const w = parseDriverWallet(raw);
  assert.equal(withdrawalInputError(w, 5000, false), null);
  assert.equal(withdrawalInputError(w, null, true), null);
  assert.match(withdrawalInputError(w, 7001, false) ?? '', /supérieur/);
  assert.match(withdrawalInputError(w, 0, false) ?? '', /montant/);
  assert.match(withdrawalInputError(w, 60000, false) ?? '', /supérieur|maximum/);
  assert.match(withdrawalInputError({ ...w, available: 90000 }, 60000, false) ?? '', /maximum/);
  assert.match(withdrawalInputError({ ...w, phone: null }, 1000, false) ?? '', /numéro Wave/);
  assert.match(withdrawalInputError({ ...w, pendingPhone: '+221780000000' }, 1000, false) ?? '', /vérification/);
  const open = { ...w, history: [{ ...w.history[0], status: 'requested' }] };
  assert.match(withdrawalInputError(open, 1000, false) ?? '', /déjà en cours/);
  assert.equal(isOpenWithdrawal('unknown'), true);
  assert.equal(isOpenWithdrawal('cancelled'), false);
});

test('moyen de réception : Orange Money reconnu, Wave par défaut, valeur inconnue = Wave', () => {
  assert.equal(parseDriverWallet({ method: { phone: '+221771112233', provider: 'orange_money' } }).provider, 'orange_money');
  assert.equal(parseDriverWallet({ method: { phone: '+221771112233', provider: 'wave' } }).provider, 'wave');
  assert.equal(parseDriverWallet({ method: { phone: '+221771112233', provider: 'paypal' } }).provider, 'wave');
  assert.equal(parseDriverWallet({}).provider, 'wave');
});

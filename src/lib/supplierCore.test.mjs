// Fournisseurs : marge, formats, validation du formulaire.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  grossMargin, marginPercent, formatFcfa, formatMargin, parseUnitCost, normalizeSenegalPhone, whatsappLink, telLink,
  validateSupplierForm, autoPaymentBlockers, EMPTY_SUPPLIER_FORM,
} from './supplierCore.ts';

const ok = { ...EMPTY_SUPPLIER_FORM, name: 'Diwaanu Wakana' };
const complete = { ...ok, preferredPaymentProvider: 'wave', paymentPhone: '77 123 45 67', paymentBeneficiaryName: 'A. Diop', paymentVerified: true };

test('marge brute = prix de vente - prix fournisseur', () => {
  assert.equal(grossMargin(10000, 7500), 2500);
  assert.equal(grossMargin(5000, 5000), 0);
  assert.equal(grossMargin(5000, 6000), -1000);
  assert.equal(grossMargin(5000, null), null);
  assert.equal(grossMargin(null, 100), null);
  assert.equal(marginPercent(10000, 7500), 25);
  assert.equal(marginPercent(0, 100), null);
});

test('formatage', () => {
  assert.equal(formatFcfa(12500), '12 500 FCFA');
  assert.equal(formatFcfa(null), '—');
  assert.equal(formatMargin(10000, 7500), '2 500 FCFA (25 %)');
  assert.equal(formatMargin(10000, null), '—');
});

test('prix fournisseur saisi', () => {
  assert.deepEqual(parseUnitCost(''), { value: null });
  assert.equal(parseUnitCost('7 500').value, 7500);
  assert.ok(parseUnitCost('0').error);
  assert.ok(parseUnitCost('12,5').error);
  assert.ok(parseUnitCost('-3').error);
  assert.ok(parseUnitCost('abc').error);
});

test('téléphone sénégalais', () => {
  assert.equal(normalizeSenegalPhone('77 123 45 67'), '771234567');
  assert.equal(normalizeSenegalPhone('+221 77 123 45 67'), '771234567');
  assert.equal(normalizeSenegalPhone('00221771234567'), '771234567');
  assert.equal(normalizeSenegalPhone('221771234567'), '771234567');
  assert.equal(normalizeSenegalPhone('331234567'), null);
  assert.equal(normalizeSenegalPhone('7712345'), null);
  assert.equal(normalizeSenegalPhone(null), null);
  assert.equal(whatsappLink('77 123 45 67'), 'https://wa.me/221771234567');
  assert.equal(telLink('771234567'), 'tel:+221771234567');
  assert.equal(telLink('abc'), null);
});

test('nom du fournisseur', () => {
  assert.deepEqual(validateSupplierForm(ok), {});
  for (const bad of ['', 'A', 'a@b.com', 'https://x.sn', 'Atelier 77 123 45 67', 'x'.repeat(81)]) {
    assert.ok(validateSupplierForm({ ...ok, name: bad }).name, bad);
  }
});

test('GPS complet ou absent, dans les bornes', () => {
  assert.deepEqual(validateSupplierForm({ ...ok, latitude: '14.7167', longitude: '-17.4677' }), {});
  assert.deepEqual(validateSupplierForm({ ...ok, latitude: '14,7167', longitude: '-17,4677' }), {});
  assert.ok(validateSupplierForm({ ...ok, latitude: '14.7' }).gps);
  assert.ok(validateSupplierForm({ ...ok, longitude: '-17.4' }).gps);
  assert.ok(validateSupplierForm({ ...ok, latitude: '91', longitude: '0' }).gps);
  assert.ok(validateSupplierForm({ ...ok, latitude: '0', longitude: '181' }).gps);
  assert.ok(validateSupplierForm({ ...ok, latitude: 'abc', longitude: '1' }).gps);
});

test('téléphones du formulaire', () => {
  assert.ok(validateSupplierForm({ ...ok, phone: '123' }).phone);
  assert.ok(validateSupplierForm({ ...ok, whatsappPhone: '123' }).whatsappPhone);
  assert.ok(validateSupplierForm({ ...ok, paymentPhone: '123' }).paymentPhone);
  assert.deepEqual(validateSupplierForm({ ...ok, phone: '+221 78 000 00 00' }), {});
});

test('paiement automatique : seulement si tout est complet et vérifié', () => {
  assert.deepEqual(validateSupplierForm({ ...complete, autoPaymentsEnabled: true }), {});
  assert.deepEqual(autoPaymentBlockers(complete), []);
  for (const patch of [
    { isActive: false }, { preferredPaymentProvider: '' }, { paymentPhone: '' },
    { paymentBeneficiaryName: ' ' }, { paymentVerified: false },
  ]) {
    const f = { ...complete, ...patch, autoPaymentsEnabled: true };
    assert.ok(validateSupplierForm(f).autoPaymentsEnabled, JSON.stringify(patch));
  }
  // Désactivé : aucune exigence.
  assert.deepEqual(validateSupplierForm({ ...ok, autoPaymentsEnabled: false }), {});
});

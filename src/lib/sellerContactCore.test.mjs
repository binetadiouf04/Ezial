// Tests du contact des vendeuses depuis Ezial Admin (code pur).
import test from 'node:test';
import assert from 'node:assert/strict';
import { whatsappNumber, whatsappLink, telLink, mailtoLink, payoutState, providerLabel, PAYOUT_MISSING_MESSAGE } from './sellerContactCore.ts';

test('numéro WhatsApp : indicatif 221 ajouté, + et espaces retirés', () => {
  assert.equal(whatsappNumber('77 123 45 67'), '221771234567');
  assert.equal(whatsappNumber('+221 77 123 45 67'), '221771234567');
  assert.equal(whatsappNumber('00221771234567'), '221771234567');
  assert.equal(whatsappNumber('33 820 00 00'), '221338200000');
  assert.equal(whatsappNumber('+33 6 12 34 56 78'), '33612345678');
  assert.equal(whatsappNumber('221-77-123-45-67'), '221771234567');
});

test('numéro inutilisable : aucun lien', () => {
  assert.equal(whatsappNumber(null), null);
  assert.equal(whatsappNumber(''), null);
  assert.equal(whatsappNumber('123'), null);
  assert.equal(whatsappLink('abc'), null);
  assert.equal(telLink(undefined), null);
});

test('liens WhatsApp, appel et e-mail', () => {
  assert.equal(whatsappLink('77 123 45 67'), 'https://wa.me/221771234567');
  const withText = whatsappLink('77 123 45 67', PAYOUT_MISSING_MESSAGE);
  assert.ok(withText.startsWith('https://wa.me/221771234567?text='));
  assert.equal(decodeURIComponent(withText.split('?text=')[1]), PAYOUT_MISSING_MESSAGE);
  assert.equal(telLink('77 123 45 67'), 'tel:+221771234567');
  assert.equal(mailtoLink(' awa@exemple.sn '), 'mailto:awa@exemple.sn');
  assert.equal(mailtoLink('pas-un-email'), null);
  assert.equal(mailtoLink(null), null);
});

test('état du paiement : un compte validé suffit', () => {
  assert.equal(payoutState([]), 'missing');
  assert.equal(payoutState([{ status: 'rejected' }, { status: 'superseded' }]), 'missing');
  assert.equal(payoutState([{ status: 'pending_review' }]), 'pending');
  assert.equal(payoutState([{ status: 'pending_review' }, { status: 'approved' }]), 'ok');
});

test('nom du moyen de paiement', () => {
  assert.equal(providerLabel('wave'), 'Wave');
  assert.equal(providerLabel('orange_money'), 'Orange Money');
});

test('adresse technique « sellers.ezial.internal » : pas de lien e-mail', () => {
  assert.equal(mailtoLink('boutique@sellers.ezial.internal'), null);
});

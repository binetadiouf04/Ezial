// E-mails d'arrivée : réglage exact signalé, exemples adaptés au pays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { emailDispatchOutcome, arrivalPlaceholders } from './intlEmailCore.ts';

test('email-dispatch : envoyé, ou réglage exact nommé', () => {
  assert.deepEqual(emailDispatchOutcome({ configured: true, sent: 1 }), { sent: true });
  assert.match(emailDispatchOutcome({ configured: false, missing: 'RESEND_API_KEY' }).reason, /RESEND_API_KEY/);
  assert.match(emailDispatchOutcome({ configured: false, missing: 'EMAIL_FROM' }).reason, /EMAIL_FROM/);
  assert.equal(emailDispatchOutcome({ configured: false, missing: 'EMAIL_FROM', message: 'Domaine non vérifié (EMAIL_FROM).' }).reason, 'Domaine non vérifié (EMAIL_FROM).');
  assert.match(emailDispatchOutcome({ configured: false }).reason, /RESEND_API_KEY/);
});

test('exemples de saisie : jamais français pour le Canada', () => {
  const ca = arrivalPlaceholders('CA');
  assert.match(ca.phone, /^\+1 /);
  assert.doesNotMatch(ca.address, /Paris|75018/);
  assert.match(arrivalPlaceholders('FR').address, /Paris/);
  assert.match(arrivalPlaceholders(undefined).phone, /^\+33/);
});

// Réglages d'envoi des e-mails : le paramètre manquant ou refusé est nommé précisément.
// Lancer : npm run test:security
import test from 'node:test';
import assert from 'node:assert/strict';
import { emailConfigProblem, resendErrorProblem, senderAddress, DEFAULT_EMAIL_FROM } from './emailConfig.ts';

test('adresse d’expédition lue dans « Nom <adresse> » ou seule', () => {
  assert.equal(senderAddress(DEFAULT_EMAIL_FROM), 'commandes@ezial.net');
  assert.equal(senderAddress('commandes@ezial.net'), 'commandes@ezial.net');
  assert.equal(senderAddress('Ezial'), null);
  assert.equal(senderAddress('Ezial <pas-une-adresse>'), null);
});

test('service de courriel absent : RESEND_API_KEY nommée', () => {
  assert.equal(emailConfigProblem('', 'Ezial <commandes@ezial.net>')?.param, 'RESEND_API_KEY');
  assert.equal(emailConfigProblem(undefined, undefined)?.param, 'RESEND_API_KEY');
  assert.match(emailConfigProblem('  ', null).message, /RESEND_API_KEY/);
});

test('adresse d’expédition invalide : EMAIL_FROM nommée ; absente : valeur par défaut acceptée', () => {
  assert.equal(emailConfigProblem('re_x', 'Ezial')?.param, 'EMAIL_FROM');
  assert.equal(emailConfigProblem('re_x', ''), null);
  assert.equal(emailConfigProblem('re_x', 'Ezial <commandes@ezial.net>'), null);
});

test('erreurs Resend : domaine non vérifié → EMAIL_FROM ; clé refusée → RESEND_API_KEY ; autre → rien', () => {
  const d = resendErrorProblem(403, 'The ezial.net domain is not verified. Please, add and verify your domain on https://resend.com/domains', DEFAULT_EMAIL_FROM);
  assert.equal(d?.param, 'EMAIL_FROM');
  assert.match(d.message, /ezial\.net/);
  assert.equal(resendErrorProblem(422, 'Invalid `from` field. The email address needs to follow the `email@example.com` format.', 'x')?.param, 'EMAIL_FROM');
  assert.equal(resendErrorProblem(401, 'Missing API key in the authorization header.', DEFAULT_EMAIL_FROM)?.param, 'RESEND_API_KEY');
  assert.equal(resendErrorProblem(403, 'API key is invalid', DEFAULT_EMAIL_FROM)?.param, 'RESEND_API_KEY');
  assert.equal(resendErrorProblem(422, 'Invalid `to` field.', DEFAULT_EMAIL_FROM), null);
  assert.equal(resendErrorProblem(500, 'Internal server error', DEFAULT_EMAIL_FROM), null);
});

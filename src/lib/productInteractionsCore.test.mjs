// Tests des interactions comptées dans les tendances (vues internes exclues).
import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldRecordInteraction } from './productInteractionsCore.ts';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const env = (over = {}) => ({ hostname: 'www.ezial.net', pathname: '/produit/robe', search: '', userAgent: UA, webdriver: false, ...over });

test('client sur le site public : enregistré', () => {
  assert.equal(shouldRecordInteraction(env()), true);
  assert.equal(shouldRecordInteraction(env({ hostname: 'ezial.net' })), true);
});

test('espaces internes : jamais enregistrés', () => {
  assert.equal(shouldRecordInteraction(env({ hostname: 'admin.ezial.net' })), false);
  assert.equal(shouldRecordInteraction(env({ hostname: 'livreur.ezial.net' })), false);
  assert.equal(shouldRecordInteraction(env({ pathname: '/pro/seller/produits' })), false);
  assert.equal(shouldRecordInteraction(env({ pathname: '/pro' })), false);
});

test('aperçus et déploiements de test : jamais enregistrés', () => {
  assert.equal(shouldRecordInteraction(env({ search: '?apercu=1' })), false);
  assert.equal(shouldRecordInteraction(env({ search: '?preview' })), false);
  assert.equal(shouldRecordInteraction(env({ hostname: 'abc123.ezial.pages.dev' })), false);
  assert.equal(shouldRecordInteraction(env({ hostname: 'localhost' })), false);
});

test('prérendu, robots, navigateurs automatisés : jamais enregistrés', () => {
  assert.equal(shouldRecordInteraction(env({ webdriver: true })), false);
  assert.equal(shouldRecordInteraction(env({ userAgent: 'Mozilla/5.0 HeadlessChrome/120.0' })), false);
  assert.equal(shouldRecordInteraction(env({ userAgent: 'Googlebot/2.1' })), false);
  assert.equal(shouldRecordInteraction(env({ userAgent: 'WhatsApp/2.23' })), false);
});

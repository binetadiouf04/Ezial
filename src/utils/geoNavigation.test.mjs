import test from 'node:test';
import assert from 'node:assert/strict';
import { navigationUrlFor, hasNavigationTarget } from './geo.ts';

test('itinéraire : GPS préféré, les trois applications proposées', () => {
  const t = { latitude: 14.6937, longitude: -17.4441, address: 'Ignorée si GPS' };
  assert.match(navigationUrlFor('google', t), /google\.com\/maps\/dir\/.*14\.6937,-17\.4441/);
  assert.match(navigationUrlFor('apple', t), /maps\.apple\.com\/\?daddr=14\.6937,-17\.4441/);
  assert.match(navigationUrlFor('waze', t), /waze\.com\/ul\?ll=14\.6937,-17\.4441&navigate=yes/);
});

test('itinéraire : sans GPS, adresse écrite pour chacune des trois applications', () => {
  const t = { address: '12 rue Sainte-Catherine, Montréal' };
  assert.match(navigationUrlFor('google', t), /destination=12%20rue%20Sainte-Catherine%2C%20Montr%C3%A9al/);
  assert.match(navigationUrlFor('apple', t), /daddr=12%20rue/);
  assert.match(navigationUrlFor('waze', t), /waze\.com\/ul\?q=12%20rue.*&navigate=yes/);
});

test('itinéraire : sans GPS ni adresse, aucun lien', () => {
  assert.equal(hasNavigationTarget({}), false);
  assert.equal(hasNavigationTarget({ address: '   ' }), false);
  assert.equal(hasNavigationTarget({ latitude: 14.7 }), false);
  assert.equal(navigationUrlFor('waze', { address: '' }), null);
  assert.equal(hasNavigationTarget({ latitude: 14.7, longitude: -17.4 }), true);
  assert.equal(hasNavigationTarget({ address: 'Dakar' }), true);
});

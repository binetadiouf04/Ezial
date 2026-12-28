import test from 'node:test';
import assert from 'node:assert/strict';
import { receptionOptions, shopReception } from './receptionCore.ts';

const oui = { id: 'djelo', pickupEnabled: true };
const oui2 = { id: 'serus', pickupEnabled: true };
const non = { id: 'ezial', pickupEnabled: false };

test('retrait proposé seulement si la boutique l’accepte', () => {
  assert.deepEqual(receptionOptions([oui]), { pickup: true, perShop: [] });
  assert.deepEqual(receptionOptions([non]), { pickup: false, perShop: [] });
  assert.deepEqual(receptionOptions([]), { pickup: false, perShop: [] });
  assert.deepEqual(receptionOptions([{ id: 'x' }]), { pickup: false, perShop: [] });
});

test('plusieurs boutiques : choix pour chacune de celles qui acceptent le retrait', () => {
  assert.deepEqual(receptionOptions([oui, oui2]), { pickup: true, perShop: ['djelo', 'serus'] });
  assert.deepEqual(receptionOptions([oui, non]), { pickup: false, perShop: ['djelo'] });
});

test('retrait déjà choisi puis refusé par la boutique : livraison', () => {
  assert.equal(shopReception(oui, 'pickup'), 'pickup');
  assert.equal(shopReception(non, 'pickup'), 'delivery');
  assert.equal(shopReception(undefined, 'pickup'), 'delivery');
  assert.equal(shopReception(oui, undefined), 'delivery');
});

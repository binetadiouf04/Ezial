import test from 'node:test';
import assert from 'node:assert/strict';
import { cannotOrderFrom, receptionOptions, shopReception } from './receptionCore.ts';

const oui = { id: 'djelo', pickupEnabled: true };
const oui2 = { id: 'serus', pickupEnabled: true };
const non = { id: 'ezial', pickupEnabled: false };

test('retrait proposé seulement si la boutique l’accepte', () => {
  assert.deepEqual(receptionOptions([oui]), { delivery: true, pickup: true, perShop: [] });
  assert.deepEqual(receptionOptions([non]), { delivery: true, pickup: false, perShop: [] });
  assert.deepEqual(receptionOptions([]), { delivery: true, pickup: false, perShop: [] });
  assert.deepEqual(receptionOptions([{ id: 'x' }]), { delivery: true, pickup: false, perShop: [] });
});

test('plusieurs boutiques : choix pour chacune de celles qui acceptent le retrait', () => {
  assert.deepEqual(receptionOptions([oui, oui2]), { delivery: true, pickup: true, perShop: ['djelo', 'serus'] });
  assert.deepEqual(receptionOptions([oui, non]), { delivery: true, pickup: false, perShop: ['djelo'] });
});

test('retrait déjà choisi puis refusé par la boutique : livraison', () => {
  assert.equal(shopReception(oui, 'pickup'), 'pickup');
  assert.equal(shopReception(non, 'pickup'), 'delivery');
  assert.equal(shopReception(undefined, 'pickup'), 'delivery');
  assert.equal(shopReception(oui, undefined), 'delivery');
});

test('boutique sans position : jamais de livraison proposée, ni de commande impossible à finir', () => {
  const gps = { latitude: 14.7, longitude: -17.4 };
  assert.equal(cannotOrderFrom({ ...gps, pickupEnabled: false }), false);
  assert.equal(cannotOrderFrom({ pickupEnabled: false }), true);
  assert.equal(cannotOrderFrom({ latitude: null, longitude: null, pickupEnabled: true }), false);
  assert.equal(cannotOrderFrom(undefined), false);
  const retraitSeul = { id: 'serus', pickupEnabled: true, deliverable: false };
  assert.equal(shopReception(retraitSeul, 'delivery'), 'pickup');
  assert.deepEqual(receptionOptions([retraitSeul]), { delivery: false, pickup: true, perShop: [] });
  assert.equal(receptionOptions([retraitSeul, { ...oui, deliverable: true }]).delivery, true);
});

test('photo de boutique : enregistrée avant de supprimer l’ancienne', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./supabaseSellerShop.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('async function persistShopAsset'), src.indexOf('export async function removeShopAsset'));
  assert.ok(fn.indexOf(".update(") > 0 && fn.indexOf(".update(") < fn.indexOf('.remove('));
  assert.ok(fn.indexOf('if (error) return') < fn.indexOf('.remove('));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { packGuestState, unpackGuestState, mergeCartLines, MAX_CARRY_LINES, MAX_CARRY_FAVORITES } from './guestCarryOverCore.ts';

const line = (p, extra = {}) => ({ productId: p, shopId: 's1', quantity: 1, variants: { Taille: 'M', Couleur: 'Noir' }, ...extra });

test('rien à garder : null', () => {
  assert.equal(packGuestState([], []), null);
  assert.equal(packGuestState([{ productId: '<script>', shopId: 's1', quantity: 1 }], ['x y']), null);
});
test('lignes valides gardées, prix et champs inconnus retirés, quantité bornée', () => {
  const r = packGuestState([{ ...line('p1', { quantity: 500, unitPrice: 1, evil: 'x' }) }], ['f1', 'f1', 'f2']);
  assert.deepEqual(r.cart, [{ productId: 'p1', shopId: 's1', quantity: 99, variants: { Taille: 'M', Couleur: 'Noir' } }]);
  assert.deepEqual(r.favorites, ['f1', 'f2']);
});
test('bornes : seules les dernières lignes et les derniers favoris sont gardés (jeton de connexion léger)', () => {
  const many = Array.from({ length: 40 }, (_, i) => line(`p${i}`));
  const r = packGuestState(many, Array.from({ length: 80 }, (_, i) => `f${i}`));
  assert.equal(r.cart.length, MAX_CARRY_LINES);
  assert.equal(r.cart.at(-1).productId, 'p39');
  assert.equal(r.favorites.length, MAX_CARRY_FAVORITES);
  assert.ok(JSON.stringify(r).length < 4000);
});
test('relecture : données invalides ignorées', () => {
  assert.equal(unpackGuestState(null), null);
  assert.equal(unpackGuestState('x'), null);
  assert.deepEqual(unpackGuestState({ cart: [line('p1')], favorites: ['f1'] }).cart.length, 1);
});
test('fusion : pas de doublon, l’existant n’est jamais écrasé', () => {
  const current = [line('p1', { quantity: 3 })];
  const merged = mergeCartLines(current, [line('p1', { quantity: 9 }), line('p2'), line('p1', { variants: { Taille: 'L' } })]);
  assert.deepEqual(merged.map((l) => `${l.productId}:${l.quantity}:${l.variants.Taille}`), ['p1:3:M', 'p2:1:M', 'p1:1:L']);
  assert.equal(mergeCartLines(current, []).length, 1);
});

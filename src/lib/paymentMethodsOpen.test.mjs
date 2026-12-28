// Wave masqué au checkout tant qu'il n'est pas activé (bug du 10 déc. 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedMethodId, visibleMethodIds } from './paymentMethodsOpenCore.ts';

const ids = ['wave', 'orange_money'];
test('Wave fermé : seul Orange Money est proposé', () => {
  assert.deepEqual(visibleMethodIds(ids, { wave: false, orangeMoney: true }), ['orange_money']);
});
test('Wave ouvert : les deux sont proposés', () => {
  assert.deepEqual(visibleMethodIds(ids, { wave: true, orangeMoney: true }), ['wave', 'orange_money']);
});
test('état inconnu : Wave jamais proposé par défaut', () => {
  assert.deepEqual(visibleMethodIds(ids, null), ['orange_money']);
});
test('rien n’est coché d’avance ; le choix de la cliente est gardé tant qu’il est proposé', () => {
  assert.equal(selectedMethodId(['wave', 'orange_money'], null), null);
  assert.equal(selectedMethodId(['orange_money'], null), null);
  assert.equal(selectedMethodId(['wave', 'orange_money'], 'orange_money'), 'orange_money');
  assert.equal(selectedMethodId(['wave', 'orange_money'], 'wave'), 'wave');
  assert.equal(selectedMethodId(['orange_money'], 'wave'), null, 'moyen fermé entre-temps : on redemande');
});

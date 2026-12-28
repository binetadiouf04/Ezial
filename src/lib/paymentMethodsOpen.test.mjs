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
test('Wave coché d’avance, même après un chargement où il était encore inconnu', () => {
  assert.equal(selectedMethodId(visibleMethodIds(ids, null), null), 'orange_money');
  assert.equal(selectedMethodId(visibleMethodIds(ids, { wave: true, orangeMoney: true }), null), 'wave');
});
test('le choix de la cliente est gardé ; un moyen fermé ne reste jamais coché', () => {
  assert.equal(selectedMethodId(['wave', 'orange_money'], 'orange_money'), 'orange_money');
  assert.equal(selectedMethodId(['orange_money'], 'wave'), 'orange_money');
  assert.equal(selectedMethodId([], null), 'orange_money');
});

// Wave masqué au checkout tant qu'il n'est pas activé (bug du 10 déc. 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleMethodIds } from './paymentMethodsOpenCore.ts';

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

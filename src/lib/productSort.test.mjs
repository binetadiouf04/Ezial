import test from 'node:test';
import assert from 'node:assert/strict';
import { sortByDate } from './productSort.ts';

const list = [
  { id: 'b', createdAt: '2026-12-10T10:00:00+00:00' },
  { id: 'x' },
  { id: 'a', createdAt: '2026-11-01T08:00:00Z' },
  { id: 'c', createdAt: '2026-12-19 18:14:22.721021+00' },
  { id: 'd', createdAt: '2026-12-19T18:14:22.9Z' },
];
test('plus récents : strictement du plus récent au plus ancien, sans date en dernier', () => {
  assert.deepEqual(sortByDate(list, 'desc').map((p) => p.id), ['d', 'c', 'b', 'a', 'x']);
});
test('plus anciens : strictement du plus ancien au plus récent, sans date en dernier', () => {
  assert.deepEqual(sortByDate(list, 'asc').map((p) => p.id), ['a', 'b', 'c', 'd', 'x']);
});
test('la liste d’origine n’est pas modifiée', () => {
  const copy = JSON.stringify(list);
  sortByDate(list, 'desc'); sortByDate(list, 'asc');
  assert.equal(JSON.stringify(list), copy);
});

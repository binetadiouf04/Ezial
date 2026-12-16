import test from 'node:test';
import assert from 'node:assert/strict';
import { balancedColumns } from './discoverGrid.ts';

test('lignes équilibrées : 18 ronds = 3 × 6 (iPad portrait) et 2 × 9 (ordinateur)', () => {
  assert.equal(balancedColumns(18, 8), 6);
  assert.equal(balancedColumns(18, 12), 9);
});
test('16 ronds = 2 × 8 partout ; peu de ronds : une seule ligne', () => {
  assert.equal(balancedColumns(16, 8), 8);
  assert.equal(balancedColumns(16, 12), 8);
  assert.equal(balancedColumns(5, 8), 5);
});
test('jamais plus que le maximum, jamais 0', () => {
  for (let n = 1; n <= 40; n++) for (const m of [8, 12]) { const c = balancedColumns(n, m); assert.ok(c >= 1 && c <= m, `${n}/${m}`); }
  assert.equal(balancedColumns(0, 8), 8);
});

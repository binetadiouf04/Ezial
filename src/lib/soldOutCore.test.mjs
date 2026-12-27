import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stockGroupsToRestore, stockActionFor } from './soldOutCore.ts';

test('épuisé : les quantités exactes sont remises, sans inventer de stock', () => {
  const v = [{ id: 'a', stock: 10 }, { id: 'b', stock: 0 }, { id: 'c', stock: 10 }, { id: 'd', stock: 1 }];
  assert.deepEqual(stockGroupsToRestore(v), [{ stock: 10, ids: ['a', 'c'] }, { stock: 1, ids: ['d'] }]);
  assert.deepEqual(stockGroupsToRestore([{ id: 'x', stock: 0 }]), []);
});

test('épuisé : bouton seulement pour un produit en vente', () => {
  assert.equal(stockActionFor('active', 3), 'sold_out');
  assert.equal(stockActionFor('active', 0), 'restock');
  for (const s of ['draft', 'disabled', 'flagged']) assert.equal(stockActionFor(s, 3), null);
});

test('épuisé : les écritures vérifient les lignes modifiées et ne touchent jamais un stock changé entre-temps', () => {
  const src = readFileSync(new URL('./supabaseSellerProducts.ts', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('export async function markProductSoldOut'), src.indexOf('export interface DeleteProductResult'));
  assert.match(body, /update\(\{ stock: 0 \}\)\.eq\('product_id', productId\)\.gt\('stock', 0\)\.select\('id'\)/);
  assert.match(body, /\.in\('id', g\.ids\)\.eq\('stock', 0\)\.select\('id'\)/);
});

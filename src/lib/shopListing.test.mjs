import test from 'node:test';
import assert from 'node:assert/strict';
import { shopsWithProducts } from './shopListing.ts';

test('seules les boutiques avec au moins un produit sont présentées', () => {
  const shops = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const products = [{ shopId: 'a' }, { shopId: 'a' }, { shopId: 'c' }];
  assert.deepEqual(shopsWithProducts(shops, products).map((s) => s.id), ['a', 'c']);
});

test('aucun produit : aucune boutique présentée, et l’ordre d’origine est conservé', () => {
  assert.deepEqual(shopsWithProducts([{ id: 'a' }], []), []);
  const shops = [{ id: 'z' }, { id: 'y' }];
  assert.deepEqual(shopsWithProducts(shops, [{ shopId: 'y' }, { shopId: 'z' }]).map((s) => s.id), ['z', 'y']);
});

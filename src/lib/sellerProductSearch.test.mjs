import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesProductSearch } from './sellerProductSearch.ts';

const robe = { reference: 'EZ-EZI-0182', name: 'Robe sirène corset drapée à bretelles tressées', category: 'vetements', variants: [{ attributes: { Taille: 'S', Couleur: 'Vert émeraude' } }, { attributes: null }] };

test('recherche vendeur : référence entière ou numéro seul', () => {
  for (const q of ['EZ-EZI-0182', 'ez ezi 0182', '0182', '182', ' 182 ']) assert.equal(matchesProductSearch(robe, q), true, q);
  for (const q of ['0183', 'EZ-GLO-0182']) assert.equal(matchesProductSearch(robe, q), false, q);
});

test('recherche vendeur : nom, couleur et catégorie, sans accents, dans n’importe quel ordre', () => {
  for (const q of ['robes sirene', 'TRESSÉES robe', 'emeraude', 'corset vert']) assert.equal(matchesProductSearch(robe, q), true, q);
  assert.equal(matchesProductSearch(robe, 'vêtements', 'Vêtements'), true);
  assert.equal(matchesProductSearch(robe, 'robe bleue'), false);
  assert.equal(matchesProductSearch(robe, '  '), true);
});

test('liste vendeur : stocks lus par pages, jamais coupés à 1 000 variantes', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('./supabaseSellerProducts.ts', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function fetchSellerProducts'), src.indexOf('export interface ArchivedSellerProduct'));
  assert.equal(fn.match(/fetchAllRows\(/g).length, 2);
});

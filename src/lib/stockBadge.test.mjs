// Badge de stock des cartes produits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stockBadge, isSoldOut, soldOutLast } from './stockBadge.ts';

test('1 à 3 unités : « Plus que X ! »', () => {
  assert.deepEqual(stockBadge({ stock: 1 }), { kind: 'low', label: 'Plus que 1 !' });
  assert.deepEqual(stockBadge({ stock: 2 }), { kind: 'low', label: 'Plus que 2 !' });
  assert.deepEqual(stockBadge({ stock: 3 }), { kind: 'low', label: 'Plus que 3 !' });
});

test('4 unités ou plus : aucun badge', () => {
  assert.equal(stockBadge({ stock: 4 }), null);
  assert.equal(stockBadge({ stock: 12 }), null);
  assert.equal(stockBadge({ stock: 99999 }), null);
});

test('stock nul : badge « Sold out »', () => {
  assert.deepEqual(stockBadge({ stock: 0 }), { kind: 'out', label: 'Sold out' });
});

test('stock inconnu ou invalide : aucun badge (jamais d’information inventée)', () => {
  assert.equal(stockBadge({}), null);
  assert.equal(stockBadge({ stock: null }), null);
  assert.equal(stockBadge({ stock: undefined }), null);
  assert.equal(stockBadge({ stock: Number.NaN }), null);
  assert.equal(stockBadge({ stock: -2 }), null);
});

test('tissus : seul « Sold out » s’applique, jamais « Plus que X ! »', () => {
  assert.equal(stockBadge({ stock: 1, saleMode: 'piece' }), null);
  assert.equal(stockBadge({ stock: 2, saleMode: 'metre' }), null);
  assert.deepEqual(stockBadge({ stock: 0, saleMode: 'metre' }), { kind: 'out', label: 'Sold out' });
});

test('stock = somme des variantes : une variante vide ne suffit pas à rendre « Sold out »', () => {
  const variants = [{ stock: 0 }, { stock: 2 }, { stock: 0 }];
  const stock = variants.reduce((s, v) => s + v.stock, 0);
  assert.deepEqual(stockBadge({ stock }), { kind: 'low', label: 'Plus que 2 !' });
  assert.deepEqual(stockBadge({ stock: [{ stock: 0 }, { stock: 0 }].reduce((s, v) => s + v.stock, 0) }), { kind: 'out', label: 'Sold out' });
  assert.equal(stockBadge({ stock: [{ stock: 2 }, { stock: 3 }].reduce((s, v) => s + v.stock, 0) }), null);
});

test('isSoldOut : seulement un stock nul connu', () => {
  assert.equal(isSoldOut({ stock: 0 }), true);
  assert.equal(isSoldOut({ stock: 1 }), false);
  assert.equal(isSoldOut({ stock: 40 }), false);
  assert.equal(isSoldOut({}), false);
  assert.equal(isSoldOut({ stock: null }), false);
});

test('épuisés toujours après les autres, ordre conservé, aucun produit perdu', () => {
  const l = [{ id: 1, stock: 0 }, { id: 2, stock: 4 }, { id: 3, stock: null }, { id: 4, stock: 0 }, { id: 5, stock: 1 }];
  assert.deepEqual(soldOutLast(l).map((p) => p.id), [2, 3, 5, 1, 4]);
});

test('menus : seulement les rubriques qui ont des produits', async () => {
  const { withProducts } = await import('./liveCategories.ts');
  const cats = [
    { id: 'vetements', label: 'V', subcategories: [{ id: 'femme', label: 'F' }, { id: 'homme', label: 'H' }] },
    { id: 'chaussures', label: 'C', subcategories: [{ id: 'femme', label: 'F' }] },
    { id: 'tissus', label: 'T', subcategories: [] },
  ];
  const got = withProducts(cats, [{ category: 'vetements', subcategory: 'femme' }]);
  assert.deepEqual(got.map((c) => c.id), ['vetements', 'tissus']);
  assert.deepEqual(got[0].subcategories.map((s) => s.id), ['femme']);
  assert.equal(withProducts(cats, []).length, 3); // catalogue pas encore chargé
  assert.deepEqual(withProducts([cats[1]], [{ category: 'vetements' }], 'femme')[0].subcategories.map((s) => s.id), ['femme']);
});

test('versement fournisseur : détail lisible, jamais « [object Object] »', async () => {
  const { payoutEventDetail } = await import('./payoutEventCore.ts');
  assert.equal(payoutEventDetail({ amount: 6000, choice: 'both', provider: 'orange_money' }), '6 000 FCFA');
  assert.equal(payoutEventDetail({ providerReference: 'CI1' }), 'réf. CI1');
  assert.equal(payoutEventDetail({ error: 'Refusé.' }), 'Refusé.');
  assert.equal(payoutEventDetail({}), '');
  assert.equal(payoutEventDetail(null), '');
  assert.equal(payoutEventDetail('texte'), 'texte');
});

test('photo remplacée : l’échec d’une ancienne adresse ne bloque pas la nouvelle', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../components/SmartImage.tsx', import.meta.url), 'utf8');
  assert.match(src, /failedSrc === src/);
  assert.doesNotMatch(src, /setErrored/);
});

test('règles d’accès : listes calculées une fois, jamais de tables protégées imbriquées', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../docs/sql/regles-acces-rapides.sql', import.meta.url), 'utf8');
  const policies = sql.slice(sql.indexOf('alter policy'));
  assert.doesNotMatch(policies, /\bfrom public\./);
  assert.match(sql, /revoke all on function public\.%I\(\) from public/);
  for (const f of sql.match(/create or replace function[\s\S]*?\$\$;/g)) assert.match(f, /security definer set search_path to ''[\s\S]*auth\.uid\(\)/);
});

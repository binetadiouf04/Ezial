// « Vous aimerez » : équité entre boutiques (décision du 5 déc. 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankForYou, interleaveByShop, rankForTrendingByPopularity, leadWithShop, variedByShop, withoutShown } from './productRanking.ts';

const p = (id, shopId, category = 'beaute', subcategory = 'skincare') => ({ id, shopId, category, subcategory });
// Une grande boutique (20 fiches) et trois petites (3, 2, 1) : situation de la production.
const catalog = [
  ...Array.from({ length: 20 }, (_, i) => p(`big${i}`, 'officielle', 'vetements', `s${i % 4}`)),
  p('a1', 'A'), p('a2', 'A'), p('a3', 'A'), p('b1', 'B', 'vetements', 'femme'), p('b2', 'B', 'vetements', 'femme'), p('c1', 'C', 'sacs', 'main'),
];
const noSignal = { purchasedIds: [], favoriteIds: [], cartIds: [], viewedIds: [] };

test('alternance : un produit de chaque boutique avant un deuxième de la même', () => {
  const out = interleaveByShop([p('x1', 'X'), p('x2', 'X'), p('x3', 'X'), p('y1', 'Y'), p('z1', 'Z'), p('y2', 'Y')]);
  assert.deepEqual(out.map((x) => x.id), ['x1', 'y1', 'z1', 'x2', 'y2', 'x3']);
});

test('sans historique : les premières cartes viennent de toutes les boutiques, pas seulement de la plus grande', () => {
  for (let run = 0; run < 50; run++) {
    const out = rankForYou(catalog, noSignal);
    assert.equal(out.length, catalog.length, 'aucun produit perdu');
    assert.deepEqual(new Set(out.slice(0, 4).map((x) => x.shopId)), new Set(['officielle', 'A', 'B', 'C']));
    const firstFifteen = out.slice(0, 15);
    assert.equal(firstFifteen.filter((x) => x.shopId !== 'officielle').length, 6, 'les 6 fiches des petites boutiques sont dans les 15 premières');
  }
});

test('avec historique : la boutique et la catégorie préférées passent en premier, l’alternance reste', () => {
  const out = rankForYou(catalog, { ...noSignal, favoriteIds: ['a1'] });
  assert.equal(out[0].shopId, 'A');
  assert.deepEqual(new Set(out.slice(0, 4).map((x) => x.shopId)).size, 4);
});

test('déjà achetés ou dans le panier : toujours à la fin', () => {
  const out = rankForYou(catalog, { ...noSignal, cartIds: ['c1'], purchasedIds: ['b1'] });
  assert.deepEqual(out.slice(-2).map((x) => x.id).sort(), ['b1', 'c1']);
});

test('Tendances à l’accueil : une boutique Ezial Plus avec beaucoup de produits ne remplit pas la section', () => {
  const products = [p('a1', 'A'), p('a2', 'A'), p('a3', 'A'), p('a4', 'A'), p('b1', 'B'), p('c1', 'C')];
  const ranked = interleaveByShop(rankForTrendingByPopularity(products, new Map(), (shop) => shop === 'A'));
  assert.deepEqual(ranked.slice(0, 3).map((x) => x.shopId), ['A', 'B', 'C'], 'un produit par boutique d’abord, la boutique Plus en tête');
  assert.equal(ranked.length, products.length);
});

test('Accueil : 2 produits Ezial Boutique en tête, puis le tour de rôle, sans doublon', () => {
  const list = interleaveByShop([p('a1', 'A'), p('b1', 'B'), p('e1', 'E'), p('a2', 'A'), p('e2', 'E'), p('e3', 'E'), p('c1', 'C')]);
  const out = leadWithShop(list, (s) => s === 'E');
  assert.deepEqual(out.slice(0, 2).map((x) => x.id), ['e1', 'e2']);
  assert.deepEqual(out.slice(2, 5).map((x) => x.shopId), ['A', 'B', 'C']);
  assert.equal(new Set(out.map((x) => x.id)).size, list.length);
});

test('Accueil : ordre varié, toutes les boutiques au premier tour, aucun produit perdu', () => {
  const list = [p('a1', 'A'), p('a2', 'A'), p('a3', 'A'), p('b1', 'B'), p('c1', 'C')];
  const out = variedByShop(list);
  assert.equal(new Set(out.slice(0, 3).map((x) => x.shopId)).size, 3);
  assert.equal(new Set(out.map((x) => x.id)).size, list.length);
});

test('Accueil : un produit déjà montré plus haut n’est pas répété (sauf s’il n’en reste presque plus)', () => {
  const list = [p('a1', 'A'), p('a2', 'A'), p('a3', 'A'), p('a4', 'A'), p('a5', 'A')];
  assert.deepEqual(withoutShown(list, new Set(['a1'])).map((x) => x.id), ['a2', 'a3', 'a4', 'a5']);
  assert.equal(withoutShown(list, new Set(['a1', 'a2', 'a3'])).length, 5);
});

test('avec un historique : la sélection « Vous aimerez » change d’une visite à l’autre', () => {
  const signals = { ...noSignal, viewedIds: ['big0', 'big1', 'big2', 'big3'] };
  const firsts = new Set();
  for (let run = 0; run < 30; run++) firsts.add(rankForYou(catalog, signals).slice(0, 6).map((x) => x.id).join(','));
  assert.ok(firsts.size > 5, `sélections différentes : ${firsts.size}`);
});

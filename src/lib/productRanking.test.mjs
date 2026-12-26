// « Vous aimerez » : équité entre boutiques (décision du 5 déc. 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { rankForYou, interleaveByShop, rankForTrendingByPopularity, leadWithShop, variedByShop, withoutShown, homePriorityOf, officialPriorityOrder, balanceWithOfficial, FETES_PRIORITY_END } from './productRanking.ts';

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

// Accueil équilibré (demande du 26 déc. 2026).
const AVANT = FETES_PRIORITY_END - 1;
const n = (id, shopId, category, name) => ({ id, shopId, category, subcategory: 'x', name });

test('Accueil : tenues de fêtes et brumes Bath & Body Works reconnues, le quotidien non', () => {
  const kind = (category, name, now = AVANT) => homePriorityOf({ category, name }, now);
  assert.equal(kind('vetements', 'Robe sirène drapée à bijou'), 'fete');
  assert.equal(kind('vetements', 'Ensemble tailleur rayé'), 'fete');
  for (const name of ['Ensemble jogging à col zippé', 'Ensemble sportswear 2 pièces', 'Ensemble confort haut boutonné', 'Survêtement zippé blanc', 'Jean boyfriend', 'Garde-robeux']) assert.equal(kind('vetements', name), null, name);
  for (const name of ['Brume Bath and body works Japanese cherry', 'Brume Bath & Body Works Vanilla Romance']) assert.equal(kind('parfums', name), 'brume', name);
  assert.equal(kind('parfums', 'Bougie bath and body works Sunny Coconut'), null);
  assert.equal(kind('parfums', 'Brume autre marque'), null);
  assert.equal(kind('vetements', 'Robe sirène', FETES_PRIORITY_END), null, 'la priorité aux tenues s’arrête après les fêtes');
  assert.equal(kind('parfums', 'Brume Bath & Body Works', FETES_PRIORITY_END), 'brume');
});

test('Accueil : une carte Ezial Boutique sur deux, tenues et brumes d’abord, aucun produit perdu', () => {
  const list = [
    n('e1', 'E', 'vetements', 'Jean'), n('e2', 'E', 'bijoux', 'Bague'), n('e3', 'E', 'vetements', 'Robe longue'), n('e4', 'E', 'parfums', 'Brume Bath & Body Works'), n('e5', 'E', 'vetements', 'Ensemble palazzo'),
    n('a1', 'A', 'beaute', 'Savon'), n('b1', 'B', 'lingerie', 'Culotte'), n('c1', 'C', 'bijoux', 'Collier'), n('a2', 'A', 'beaute', 'Huile'),
  ];
  const out = balanceWithOfficial(list, (s) => s === 'E', new Set(['a2']), AVANT);
  assert.deepEqual(out.slice(0, 6).map((x) => x.id), ['e3', 'a1', 'e4', 'b1', 'e5', 'c1']);
  assert.equal(out.at(-1).id, 'a2', 'déjà acheté ou au panier : à la fin');
  assert.equal(new Set(out.map((x) => x.id)).size, list.length);
  assert.deepEqual(officialPriorityOrder([], AVANT), []);
  assert.deepEqual(balanceWithOfficial(list.slice(5), (s) => s === 'E', new Set(), AVANT).map((x) => x.id), ['a1', 'b1', 'c1', 'a2'], 'sans Ezial Boutique : ordre inchangé');
});

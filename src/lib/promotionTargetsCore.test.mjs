import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectionFromTargets, isShopSelected, isCategorySelected, toggleShop, toggleCategory, selectAllShops, clearShops,
  selectAllCategories, clearCategories, buildTargets, hasNoTarget, isWholeCatalog,
} from './promotionTargetsCore.ts';

const SHOPS = ['s1', 's2', 's3'];
const CATS = ['vetements', 'beaute', 'bijoux'];

test('nouvelle campagne : tout est coché et rien n\'est enregistré', () => {
  const sel = selectionFromTargets([]);
  assert.ok(SHOPS.every((s) => isShopSelected(sel, s)) && CATS.every((c) => isCategorySelected(sel, c)));
  assert.ok(isWholeCatalog(sel, 0));
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), []);
});

test('décocher une catégorie : seules les autres catégories sont ciblées, boutiques non restreintes', () => {
  let sel = selectionFromTargets([]);
  sel = toggleCategory(sel, 'bijoux', CATS);
  assert.ok(!isCategorySelected(sel, 'bijoux') && isCategorySelected(sel, 'beaute'));
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), [{ type: 'category', ref: 'vetements' }, { type: 'category', ref: 'beaute' }]);
});

test('décocher une boutique : seules les autres boutiques sont ciblées', () => {
  const sel = toggleShop(selectionFromTargets([]), 's2', SHOPS);
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), [{ type: 'shop', ref: 's1' }, { type: 'shop', ref: 's3' }]);
});

test('tout décocher puis choisir une boutique', () => {
  let sel = clearShops(selectionFromTargets([]));
  sel = toggleShop(sel, 's3', SHOPS);
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), [{ type: 'shop', ref: 's3' }]);
});

test('recocher toutes les boutiques à la main revient à ne pas restreindre', () => {
  let sel = clearShops(selectionFromTargets([]));
  for (const s of SHOPS) sel = toggleShop(sel, s, SHOPS);
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), []);
});

test('édition d\'une campagne existante : le type sans cible reste coché', () => {
  const sel = selectionFromTargets([{ type: 'category', ref: 'beaute' }]);
  assert.ok(sel.shopsAll && !sel.categoriesAll);
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), [{ type: 'category', ref: 'beaute' }]);
  const sel2 = selectionFromTargets([{ type: 'shop', ref: 's1' }]);
  assert.ok(!sel2.shopsAll && sel2.categoriesAll);
});

test('sous-catégories : conservées, et effacées quand la catégorie entière est cochée', () => {
  let sel = clearCategories(selectionFromTargets([]));
  sel = { ...sel, subcategoryRefs: ['beaute/maquillage'] };
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), [{ type: 'subcategory', ref: 'beaute/maquillage' }]);
  sel = toggleCategory(sel, 'beaute', CATS);
  assert.deepEqual(sel.subcategoryRefs, []);
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, []), [{ type: 'category', ref: 'beaute' }]);
});

test('produits ciblés : toujours enregistrés', () => {
  const sel = selectionFromTargets([]);
  assert.deepEqual(buildTargets(sel, SHOPS, CATS, ['p1']), [{ type: 'product', ref: 'p1' }]);
  assert.ok(!isWholeCatalog(sel, 1));
});

test('rien de coché nulle part : campagne sans cible signalée', () => {
  let sel = clearShops(clearCategories(selectionFromTargets([])));
  assert.ok(hasNoTarget(sel, 0));
  assert.ok(!hasNoTarget(sel, 1));
  sel = selectAllShops(sel);
  assert.ok(!hasNoTarget(sel, 0));
  sel = selectAllCategories(clearShops(sel));
  assert.ok(!hasNoTarget(sel, 0));
});

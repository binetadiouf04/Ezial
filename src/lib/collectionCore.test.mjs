import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectionSlugFromTitle, moveItem } from './collectionCore.ts';

test('adresse de collection : sans accents, minuscules, tirets', () => {
  assert.equal(collectionSlugFromTitle('Collection Korité'), 'collection-korite');
  assert.equal(collectionSlugFromTitle('  Tabaski 2027 !! '), 'tabaski-2027');
  assert.equal(collectionSlugFromTitle("Fête d'été & mode"), 'fete-d-ete-mode');
});
test('adresse de collection : toujours valide (3 caractères au moins, 60 au plus)', () => {
  for (const t of ['', 'Ab', '!!', 'é', 'x'.repeat(200)]) {
    const s = collectionSlugFromTitle(t);
    assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(s.length >= 3 && s.length <= 60, `${t} -> ${s}`);
  }
});
test('déplacer un produit : bornes respectées, tableau d’origine intact', () => {
  const a = [1, 2, 3];
  assert.deepEqual(moveItem(a, 0, 1), [2, 1, 3]);
  assert.deepEqual(moveItem(a, 2, 1), [1, 2, 3]);
  assert.deepEqual(moveItem(a, 0, -1), [1, 2, 3]);
  assert.deepEqual(a, [1, 2, 3]);
});

test('collection hors accueil : l’accueil et la page lisent deux fonctions différentes', () => {
  assert.match(readFileSync('src/pages/HomePage.tsx', 'utf8'), /fetchActiveCollections\(\)/);
  const page = readFileSync('src/pages/CollectionPage.tsx', 'utf8');
  assert.match(page, /fetchCollectionBySlug\(slug\)/); assert.doesNotMatch(page, /fetchActiveCollections/);
  assert.match(readFileSync('docs/sql/collections-hors-accueil.sql', 'utf8'), /c\.active and c\.show_on_home/);
});

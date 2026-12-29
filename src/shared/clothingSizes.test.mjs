import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KIDS_SHOE_SIZES, KIDS_SIZES, SIZE_SYSTEMS, OTHER_SIZE_SYSTEM_IDS, ALL_CLOTHING_SIZES, sizeSystemOf, sortSizes, normalizeCustomSize } from './clothingSizes.js';

const sys = (id) => SIZE_SYSTEMS.find((s) => s.id === id).sizes;

test('systèmes de tailles demandés', () => {
  assert.deepEqual(sys('lettres'), ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL', 'Taille standard']);
  assert.ok(!SIZE_SYSTEMS.some((s) => s.sizes.includes('Taille unique')), 'Taille unique n\'est plus proposée');
  assert.deepEqual(OTHER_SIZE_SYSTEM_IDS, ['eu', 'jeans', 'combinees']);
  assert.deepEqual(sys('eu'), ['32', '34', '36', '38', '40', '42', '44', '46', '48', '50', '52', '54', '56', '58', '60']);
  assert.equal(sys('jeans').length, 27);
  assert.equal(sys('jeans')[0], '24');
  assert.equal(sys('jeans').at(-1), '50');
  assert.ok(sys('combinees').includes('S/M') && sys('combinees').includes('36/38'));
});

test('anciennes tailles conservées', () => {
  for (const s of ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', 'Taille standard', 'Taille unique', '27', '34']) assert.ok(ALL_CLOTHING_SIZES.includes(s), s);
  assert.equal(sizeSystemOf('XXL'), 'lettres');
  assert.equal(sizeSystemOf('Taille standard'), 'lettres');
  assert.equal(sizeSystemOf('Petite'), 'perso');
});

test('tri naturel sans conversion', () => {
  assert.deepEqual(sortSizes(['XL', 'S', 'XXL', 'M', '3XL', 'XXS']), ['XXS', 'S', 'M', 'XL', 'XXL', '3XL']);
  assert.deepEqual(sortSizes(['34', '27', '30', '28']), ['27', '28', '30', '34']);
  assert.deepEqual(sortSizes(['Taille unique', 'L/XL', 'S/M', '40/42', '36', 'M']), ['M', 'S/M', 'L/XL', '36', '40/42', 'Taille unique']);
});

test('taille personnalisée', () => {
  assert.equal(normalizeCustomSize('  Petite   taille '), 'Petite taille');
  assert.equal(normalizeCustomSize('m'), 'M');
  assert.equal(normalizeCustomSize(''), null);
  assert.equal(normalizeCustomSize('x'.repeat(21)), null);
  assert.equal(normalizeCustomSize('<b>'), null);
});

import { BRA_SIZES, BRA_BANDS, BRA_CUPS, normalizeBraSize } from './clothingSizes.js';

test('soutiens-gorge : format nombre + bonnet, triés par tour de dos puis bonnet', () => {
  assert.ok(BRA_SIZES.includes('32B') && BRA_SIZES.includes('42D') && BRA_SIZES.includes('52F') && BRA_SIZES.includes('60F'));
  assert.equal(BRA_SIZES.length, BRA_BANDS.length * BRA_CUPS.length);
  assert.deepEqual(sortSizes(['52F', '44D', '42D', '42DD', '44D', '50D']), ['42D', '42DD', '44D', '44D', '50D', '52F']);
  assert.deepEqual(sortSizes(['M', '42D', '36', 'S']), ['S', 'M', '36', '42D']);
});
test('soutiens-gorge : normalisation et refus des autres formats', () => {
  assert.equal(normalizeBraSize('42 d'), '42D');
  assert.equal(normalizeBraSize(' 52f '), '52F');
  assert.equal(normalizeBraSize('M'), null);
  assert.equal(normalizeBraSize('42'), null);
});

test('tailles enfants : classées par âge, jamais mélangées aux tailles adultes', () => {
  assert.deepEqual(sortSizes(['4 ans', '3-6 mois', '10 ans', '12-18 mois', '2 ans', '0-3 mois']), ['0-3 mois', '3-6 mois', '12-18 mois', '2 ans', '4 ans', '10 ans']);
  assert.equal(KIDS_SIZES.includes('14 ans'), true);
  assert.equal(KIDS_SIZES.some((s) => ALL_CLOTHING_SIZES.includes(s)), false);
});

test('chaussures et accessoires enfants : pointures 16 à 39, présents dans le menu, les filtres et le HTML statique', () => {
  assert.equal(KIDS_SHOE_SIZES[0], '16');
  assert.equal(KIDS_SHOE_SIZES.at(-1), '39');
  assert.equal(KIDS_SHOE_SIZES.length, 24);
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const kids = read('../data/categories.ts').match(/\{ id: 'enfants'[\s\S]*?\n {2}\]\}/)[0];
  assert.match(kids, /\{ id: 'chaussures', label: 'Chaussures' \}/);
  assert.match(kids, /\{ id: 'accessoires', label: 'Accessoires' \}/);
  const filters = read('../data/filters.ts');
  assert.match(filters, /'enfants\/chaussures': \[[\s\S]*?label: 'Pointure', options: kidsShoeSizes/);
  assert.match(filters, /'enfants\/accessoires': \[/);
  assert.match(read('../../scripts/prerender-seo.mjs'), /bebes: 'Bébés', chaussures: 'Chaussures', accessoires: 'Accessoires'/);
  // Le filtre client reconnaît la variante « Pointure » par son libellé.
  assert.match(read('../pages/CategoryPage.tsx'), /norm\(v\.name\) === labelNorm/);
});

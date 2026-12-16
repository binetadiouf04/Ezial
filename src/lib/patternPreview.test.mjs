// Tests de l'aperçu des motifs / imprimés (code pur).
import test from 'node:test';
import assert from 'node:assert/strict';
import { patternPreview, normalizePatternName, isPatternOptionName, NEUTRAL_PATTERN_PREVIEW } from './patternPreview.ts';
import { readFileSync } from 'node:fs';

// Liste des imprimés du site, lue dans src/data/filters.ts (fichier non
// importable seul sous node : imports par alias « @/ »).
const filtersSrc = readFileSync(new URL('../data/filters.ts', import.meta.url), 'utf8');
const commonPrints = [...filtersSrc.match(/export const commonPrints: string\[\] = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('normalizePatternName retire accents, casse et ponctuation', () => {
  assert.equal(normalizePatternName('Floral / fleurs'), 'floral fleurs');
  assert.equal(normalizePatternName('  Léopard  '), 'leopard');
  assert.equal(normalizePatternName('Tie-dye'), 'tie dye');
});

// Motifs de la planche de tissus fournie : seuls ceux-là ont une photo. Les autres gardent l'aperçu neutre.
const AVEC_PHOTO = ['Léopard', 'Zèbre', 'Serpent', 'Crocodile', 'Floral', 'Pois', 'Rayures', 'Carreaux', 'Tie-dye', 'Multicolore'];
const SANS_PHOTO = ['Tigre', 'Géométrique', 'Abstrait'];

test('imprimés de la liste du site : photo pour ceux de la planche, aperçu neutre sinon (rien d’inventé)', () => {
  for (const name of commonPrints) {
    const p = patternPreview(name);
    if (AVEC_PHOTO.includes(name)) {
      assert.equal(p.known, true, name);
      assert.match(p.background, /^url\("\/patterns\/[a-z]+\.webp"\)/, name);
    } else {
      assert.deepEqual(p, NEUTRAL_PATTERN_PREVIEW, name);
    }
  }
  for (const name of SANS_PHOTO) assert.deepEqual(patternPreview(name), NEUTRAL_PATTERN_PREVIEW, name);
});

test('chaque photo référencée existe dans public/patterns', async () => {
  const { existsSync } = await import('node:fs');
  for (const name of [...AVEC_PHOTO, 'Wax']) {
    const file = patternPreview(name).background.match(/\/patterns\/([a-z]+\.webp)/)[1];
    assert.ok(existsSync(new URL(`../../public/patterns/${file}`, import.meta.url)), file);
  }
});

test('la liste du site ne propose plus Tigre, Géométrique, Abstrait ni Wax', () => {
  for (const old of ['Tigre', 'Géométrique', 'Abstrait', 'Wax / imprimé africain']) assert.ok(!commonPrints.includes(old), old);
});

test('un nom libre évoquant un motif est reconnu (« Wax bleu », « Rayé marine »)', () => {
  assert.equal(patternPreview('Wax bleu').known, true);
  assert.equal(patternPreview('Wax bleu').background, patternPreview('Wax / imprimé africain').background); // anciennes fiches
  assert.equal(patternPreview('Rayé marine').background, patternPreview('Rayures').background);
  assert.equal(patternPreview('petits pois').background, patternPreview('Pois').background);
});

test('un mot contenu dans un autre ne déclenche pas de faux motif', () => {
  // « marine » ne doit pas devenir des rayures, « poison » pas des pois.
  assert.equal(patternPreview('Bleu marine').known, false);
  assert.equal(patternPreview('Poison').known, false);
});

test('nom inconnu ou vide : aperçu neutre sobre', () => {
  assert.deepEqual(patternPreview('Modèle 3'), NEUTRAL_PATTERN_PREVIEW);
  assert.deepEqual(patternPreview(''), NEUTRAL_PATTERN_PREVIEW);
});

test('isPatternOptionName reconnaît les options de motif', () => {
  for (const n of ['Motif', 'Motif / Imprimé', 'motif/imprimé', 'Imprimé', 'Imprimés']) assert.equal(isPatternOptionName(n), true, n);
  for (const n of ['Couleur', 'Taille', 'Couleur / Imprimé', 'Pointure']) assert.equal(isPatternOptionName(n), false, n);
});

// Tests des combinaisons de couleurs saisies par le vendeur (montres).
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowsCustomColorCombos, normalizeCustomColor, addCustomColor, customColorTexts, findSameName, normalizeVolume, optionTitle, sortVolumes } from './variantValues.ts';

test('combinaisons de couleurs (et non imprimés) : uniquement Bijoux > Montres', () => {
  assert.equal(allowsCustomColorCombos('bijoux', 'montres'), true);
  for (const [c, s] of [['bijoux', 'colliers'], ['bijoux', 'lunettes'], ['vetements', 'femme'], ['bijoux', '']]) {
    assert.equal(allowsCustomColorCombos(c, s), false, `${c}/${s}`);
  }
});

test('saisie nettoyée : espaces, « / », majuscule', () => {
  assert.equal(normalizeCustomColor('  cadran blanc/bracelet   noir '), 'Cadran blanc / Bracelet noir');
  assert.equal(normalizeCustomColor('noir intégral'), 'Noir intégral');
  assert.equal(normalizeCustomColor('Cadran bleu / Bracelet doré'), 'Cadran bleu / Bracelet doré');
});

test('saisies refusées : vide, trop longue, séparateur interne', () => {
  for (const bad of ['', '   ', ' / ', 'Noir | Blanc', 'x'.repeat(41)]) {
    assert.equal(normalizeCustomColor(bad), null, JSON.stringify(bad));
  }
});

test('pas de doublon (casse et accents ignorés)', () => {
  const r1 = addCustomColor(['Noir', 'Cadran blanc / Bracelet noir'], 'cadran blanc / bracelet NOIR');
  assert.deepEqual(r1.values, ['Noir', 'Cadran blanc / Bracelet noir']);
  assert.equal(r1.added, null);
  const r2 = addCustomColor(['Noir intégral'], 'noir integral');
  assert.equal(r2.added, null);
  const r3 = addCustomColor(['Noir'], 'Cadran bleu / Bracelet doré');
  assert.deepEqual(r3.values, ['Noir', 'Cadran bleu / Bracelet doré']);
  assert.equal(r3.added, 'Cadran bleu / Bracelet doré');
});

test('couleur écrite par la vendeuse : texte adapté au maquillage, nom existant retrouvé', () => {
  assert.match(customColorTexts('beaute', 'maquillage').label, /teinte/);
  assert.match(customColorTexts('vetements', 'femme').label, /couleur/);
  assert.match(customColorTexts('bijoux', 'montres').label, /combinaison/);
  assert.equal(findSameName(['Rouge vif', 'Châtain foncé'], ' chatain  FONCE '), 'Châtain foncé');
  assert.equal(findSameName(['Rouge'], 'Brun espresso'), undefined);
});

test('contenances : plusieurs valeurs écrites à la main, triées de la plus petite à la plus grande', () => {
  assert.deepEqual(['6', '6ml', ' 12 ml ', '7.5', '10cl', '1 L'].map((v) => normalizeVolume(v)), ['6 ml', '6 ml', '12 ml', '7,5 ml', '100 ml', '1000 ml']);
  assert.deepEqual(['50 g', '1kg', '7.5G'].map((v) => normalizeVolume(v)), ['50 g', '1000 g', '7,5 g']);
  assert.equal(normalizeVolume('50', 'g'), '50 g');
  assert.equal(normalizeVolume('50 ml', 'g'), '50 ml');
  for (const bad of ['', '0', 'petit', '3 ml et 6 ml', '-3', '3|6']) assert.equal(normalizeVolume(bad), null, bad);
  assert.deepEqual(sortVolumes(['100 ml', '3 ml', '12 ml', '7,5 ml', '3 ml']), ['3 ml', '7,5 ml', '12 ml', '100 ml']);
  assert.deepEqual(sortVolumes(['100 g', '50 g', '30 ml']), ['30 ml', '50 g', '100 g']);
  assert.deepEqual([optionTitle('Volume', ['50 g']), optionTitle('Volume', ['50 ml']), optionTitle('Volume', ['50 g', '30 ml']), optionTitle('Taille', ['M'])], ['Poids', 'Volume', 'Contenance', 'Taille']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isFinalSale, isUnopenedOnly, RETURN_FEE_FCFA, RETURN_FEE_LABEL, RETURN_RULES, suggestedReturnFee } from './returnRules.js';
import { getInfoPage } from './infoPages.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const page = (slug) => getInfoPage(slug).markdown;

test('frais de retour : 1 000 F, sauf erreur de notre part ou demande antérieure à la règle', () => {
  assert.equal(RETURN_FEE_FCFA, 1000);
  assert.equal(suggestedReturnFee('Mauvaise taille ou mauvaise coupe', '2027-01-05T10:00:00Z'), 1000);
  assert.equal(suggestedReturnFee('Article défectueux ou endommagé', '2027-01-05T10:00:00Z'), 0);
  assert.equal(suggestedReturnFee('Erreur de couleur ou de modèle reçu', '2027-01-05T10:00:00Z'), 0);
  assert.equal(suggestedReturnFee('Mauvaise taille ou mauvaise coupe', '2027-01-01T10:00:00Z'), 0);
  assert.equal(suggestedReturnFee('Autre raison', null), 0);
});

test('les règles sont dites avant la demande, et la cliente les accepte', () => {
  const modal = read('../components/ClaimModal.tsx');
  assert.match(modal, /RETURN_RULES\.map/); assert.match(modal, /J’ai compris et j’accepte/);
  assert.match(modal, /orderShopId && motif && solution && \(!showRules \|\| accepted\)/);
  assert.equal(RETURN_RULES.length, 6);
  assert.match(modal, /canSubmit = Boolean\(!finalSale && \(!askUnopened \|\| unopened\)/);
});

test('mêmes règles dans la politique de retours, la FAQ et les CGV', () => {
  const plain = (s) => s.replace(/[\u00a0\u202f]/g, ' ');
  for (const slug of ['retours', 'centre-aide', 'conditions-generales']) {
    const text = plain(page(slug));
    assert.ok(text.includes(plain(RETURN_FEE_LABEL)), `${slug} : frais de retour`);
    assert.match(text, /livraison (payés )?[^.]*ne sont (pas|jamais) remboursés/i, `${slug} : livraison`);
    assert.match(text, /récupéré/, `${slug} : récupération`);
  }
});

test('cosmétiques et lingerie : ni repris ni échangés, dit dans les règles et la demande de retour, jamais sur la fiche produit', () => {
  for (const [c, s] of [['beaute', 'maquillage'], ['beaute', 'skincare'], ['lingerie', 'soutiens-gorge'], ['lingerie', 'slips-culottes'], ['enfants', 'cosmetiques']]) assert.equal(isFinalSale(c, s), true, `${c}/${s}`);
  for (const [c, s] of [['beaute', 'appareils-beaute'], ['lingerie', 'pyjamas'], ['vetements', 'femme'], ['enfants', 'habits-filles'], ['parfums', 'parfums']]) assert.equal(isFinalSale(c, s), false, `${c}/${s}`);
  assert.doesNotMatch(read('../pages/ProductPage.tsx'), /returnRules|Ni repris|pas ouvert/);
  for (const slug of ['retours', 'centre-aide', 'conditions-generales']) assert.match(page(slug), /cosmétiques et la lingerie ne sont ni repris ni échangés/, slug);
});

test('parfums : repris seulement s’ils ne sont pas ouverts', () => {
  assert.equal(isUnopenedOnly('parfums'), true); assert.equal(isUnopenedOnly('vetements'), false); assert.equal(isUnopenedOnly(undefined), false);
  for (const slug of ['retours', 'centre-aide', 'conditions-generales']) assert.match(page(slug), /parfum (ouvert|est repris seulement)/, slug);
});

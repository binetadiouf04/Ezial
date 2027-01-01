import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RETURN_FEE_FCFA, RETURN_FEE_LABEL, RETURN_RULES, suggestedReturnFee } from './returnRules.js';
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
  assert.equal(RETURN_RULES.length, 4);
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

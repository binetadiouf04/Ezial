import test from 'node:test';
import assert from 'node:assert/strict';
import { XOF_PER_EUR, xofToEur, formatEur, formatDays, normalizeCity, matchServedCity } from './internationalCore.ts';

test('parité fixe : 15 € = 9 839 FCFA, et retour en euros', () => {
  assert.equal(XOF_PER_EUR, 655.957);
  assert.equal(Math.round(15 * XOF_PER_EUR), 9839);
  assert.equal(xofToEur(9839), 15);
  assert.equal(xofToEur(65596), 100);
});

test('affichage en euros et délais', () => {
  assert.equal(formatEur(15).replace(/\s/g, ' '), '15 €');
  assert.equal(formatEur(12.5).replace(/\s/g, ' '), '12,50 €');
  assert.equal(formatDays(3, 7), '3 à 7 jours');
  assert.equal(formatDays(5, 5), '5 jours');
  assert.equal(formatDays(null, null), null);
});

test('ville de résidence : présélection seulement si elle est desservie', () => {
  const cities = [{ name: 'Paris' }, { name: 'Saint-Étienne' }];
  assert.equal(normalizeCity(' saint étienne '), 'saintetienne');
  assert.equal(matchServedCity('paris', cities)?.name, 'Paris');
  assert.equal(matchServedCity('Saint Etienne', cities)?.name, 'Saint-Étienne');
  assert.equal(matchServedCity('Lille', cities), null);
  assert.equal(matchServedCity('', cities), null);
});

test('formatMoney : euro et dollar canadien, sans décimales inutiles', async () => {
  const { formatMoney } = await import('./internationalCore.ts');
  assert.equal(formatMoney(13, 'EUR').replace(/\s/g, ' '), '13 €');
  assert.equal(formatMoney(18.4, 'EUR').replace(/\s/g, ' '), '18,40 €');
  assert.match(formatMoney(16, 'CAD'), /16/);
  assert.match(formatMoney(16, 'CAD'), /\$/);
});

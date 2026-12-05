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

test('point de retrait : itinéraire (lien saisi, puis GPS, puis adresse), appel, WhatsApp', async () => {
  const { pickupDirectionsUrl, telUrl, whatsappUrl } = await import('./internationalCore.ts');
  assert.equal(pickupDirectionsUrl({ mapsUrl: 'https://maps.app.goo.gl/x', latitude: 1, longitude: 2, address: 'a' }), 'https://maps.app.goo.gl/x');
  assert.equal(pickupDirectionsUrl({ mapsUrl: 'javascript:alert(1)', latitude: 45.5, longitude: -73.6 }), 'https://www.google.com/maps/dir/?api=1&destination=45.5,-73.6');
  assert.equal(pickupDirectionsUrl({ address: '261 boulevard Henri-Bourassa Ouest, Montréal, QC', postalCode: 'H3L 1N5' }),
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent('261 boulevard Henri-Bourassa Ouest, Montréal, QC, H3L 1N5')}`);
  assert.equal(pickupDirectionsUrl({ address: null, phone: '+1' }), null, 'sans adresse ni GPS ni lien : pas de bouton');
  assert.equal(telUrl('+1 418 717 0636'), 'tel:+14187170636');
  assert.equal(telUrl(''), null);
  assert.equal(whatsappUrl('+1 (438) 988-9112'), 'https://wa.me/14389889112');
  assert.equal(whatsappUrl(null), null);
});

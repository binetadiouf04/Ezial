// Tests de la date de disponibilité du stock propre d'Ezial (code pur, heure de Dakar = UTC).
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPendingAvailability, availabilityDayLabel, availabilityMessage, dakarDateInputValue, dakarDateToIso } from './productAvailabilityCore.ts';

const DATE = '2026-12-21T00:00:00Z';
const now = (iso) => Date.parse(iso);

test('avant le 21 décembre 00:00 à Dakar : pas encore disponible', () => {
  assert.equal(isPendingAvailability(DATE, now('2026-12-15T10:00:00Z')), true);
  assert.equal(isPendingAvailability(DATE, now('2026-12-20T23:59:59Z')), true);
});

test('à partir du 21 décembre 00:00 à Dakar : disponible', () => {
  assert.equal(isPendingAvailability(DATE, now('2026-12-21T00:00:00Z')), false);
  assert.equal(isPendingAvailability(DATE, now('2026-12-22T08:00:00Z')), false);
});

test('sans date ou date invalide : disponible', () => {
  assert.equal(isPendingAvailability(null), false);
  assert.equal(isPendingAvailability(undefined), false);
  assert.equal(isPendingAvailability('pas une date'), false);
});

test('message affiché à la place de « Ajouter au panier »', () => {
  assert.equal(availabilityMessage(DATE, now('2026-12-15T10:00:00Z')), 'Ce produit sera disponible le 21 décembre.');
  assert.equal(availabilityMessage('2026-12-21T00:00:00+00:00', now('2026-12-15T10:00:00Z')), 'Ce produit sera disponible le 21 décembre.');
});

test('jour de Dakar, indépendant du fuseau de l\'appareil', () => {
  assert.equal(availabilityDayLabel('2026-12-20T23:30:00Z', now('2026-12-01T00:00:00Z')), '20 décembre');
  assert.equal(availabilityDayLabel('2027-01-01T00:00:00Z', now('2026-12-15T00:00:00Z')), '1er janvier 2027');
});

test('champ date de l\'administration : aller-retour', () => {
  assert.equal(dakarDateToIso('2026-12-21'), '2026-12-21T00:00:00.000Z');
  assert.equal(dakarDateInputValue('2026-12-21T00:00:00+00:00'), '2026-12-21');
  assert.equal(dakarDateInputValue(null), '');
  assert.equal(dakarDateToIso('2026-02-30'), null);
  assert.equal(dakarDateToIso('21/12/2026'), null);
});

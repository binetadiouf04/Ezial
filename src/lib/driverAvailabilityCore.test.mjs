import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAvailability, availabilityLabel } from './driverAvailabilityCore.ts';

test('disponibilité des livreurs : lecture et libellés', () => {
  const m = parseAvailability([{ driverId: 'a', available: true, updatedAt: '2026-12-31T13:00:00Z', active: 0 }, { driverId: 'b', available: null, active: 0 }, { driverId: 'c', available: false, updatedAt: null, active: 2 }, { x: 1 }, null]);
  assert.equal(m.size, 3);
  assert.match(availabilityLabel(m.get('a')).text, /^Disponible depuis le 31 déc/); assert.equal(availabilityLabel(m.get('a')).tone, 'green');
  assert.equal(availabilityLabel(m.get('b')).text, 'Disponibilité pas encore indiquée');
  assert.equal(availabilityLabel(m.get('c')).text, 'En course (2), indisponible ensuite');
  assert.equal(availabilityLabel({ available: false, updatedAt: null, active: 0 }).text, 'Indisponible');
  assert.equal(availabilityLabel(undefined).tone, 'grey');
  assert.equal(parseAvailability(null).size, 0);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allCollected, emptyStop, parsePickups, parsePlaces, pickupError, pickupPayload, suggestedStops } from './pickupCore.ts';

const PLACES = parsePlaces([
  { kind: 'supplier', id: 's1', name: 'Momo', zone: 'Colobane', todo: '1 × Top (Noir)\n1 × Top (Rose)' },
  { kind: 'shop', id: 'b1', name: 'Glossy', zone: null, todo: null }, { kind: 'autre', id: 'x' }, null]);

test('pick up : les colis offerts remplissent les arrêts', () => {
  assert.equal(PLACES.length, 2);
  const stops = suggestedStops(PLACES);
  assert.deepEqual(stops.map((s) => [s.place, s.items]), [['supplier:s1', '1 × Top (Noir)\n1 × Top (Rose)']]);
  assert.equal(pickupError(stops), null);
  assert.deepEqual(pickupPayload(stops), [{ kind: 'supplier', id: 's1', items: '1 × Top (Noir)\n1 × Top (Rose)' }]);
});

test('pick up : saisie incomplète refusée', () => {
  assert.match(pickupError([]), /Ajoutez/);
  assert.match(pickupError([emptyStop()]), /lieu de l’arrêt 1/);
  assert.match(pickupError([{ ...emptyStop(), place: 'other', name: 'Awa', items: '1 sac' }]), /adresse/);
  assert.match(pickupError([{ ...emptyStop(), place: 'shop:b1', items: '  ' }]), /quoi récupérer/);
  assert.deepEqual(pickupPayload([{ place: 'other', name: ' Awa ', phone: '', address: 'Médina', items: ' 1 sac ' }]), [{ kind: 'other', name: 'Awa', phone: '', address: 'Médina', items: '1 sac' }]);
});

test('pick up : lecture, articles ligne par ligne, tout récupéré', () => {
  const [p, ...rest] = parsePickups([{ id: 'p', status: 'accepted', note: null, bonus: 1500, stops: [
    { id: 'a', name: 'Momo', items: '1 × Top\n\n2 × Sac', done: true, latitude: 14.6, longitude: '-17.4' }, { id: 'b', name: 'Awa', items: 'x', done: false, latitude: null }] }, { id: 'q', status: 'bizarre' }]);
  assert.equal(rest.length, 0); assert.equal(p.bonus, 1500); assert.deepEqual(p.stops[0].items, ['1 × Top', '2 × Sac']);
  assert.equal(p.stops[0].longitude, -17.4); assert.equal(p.stops[1].latitude, null);
  assert.equal(allCollected(p), false); assert.equal(allCollected({ stops: [p.stops[0]] }), true); assert.equal(allCollected({ stops: [] }), false);
  assert.deepEqual(parsePickups(undefined), []);
});

test('pick up : tables fermées, fonctions réservées, aucun argent déplacé par la base', () => {
  const sql = readFileSync(new URL('../../docs/sql/pick-up.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  assert.match(sql, /revoke all on public\.driver_pickups, public\.driver_pickup_stops from public, anon, authenticated/);
  for (const f of ['admin_pickup_places', 'admin_create_pickup', 'admin_pickups', 'admin_close_pickup']) assert.match(sql.split(`function public.${f}(`)[1].split('end $$')[0], /assert_admin\(\)/);
  for (const f of ['driver_pickups', 'driver_accept_pickup', 'driver_pickup_stop_done', 'driver_deposit_pickup']) assert.match(sql.split(`function public.${f}(`)[1].split('end $$')[0], /assert_driver\(\)/);
  assert.doesNotMatch(sql, /(insert into|update|delete from) public\.(driver_bonuses|driver_withdrawals|driver_transactions|orders)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFeeForMeters, groupPickupPoints, planRoute, nextRouteStop, pointKey } from './deliveryRoute.js';

// Matrice de distances routières fictive mais ASYMÉTRIQUE (sens réel du déplacement).
function matrix(table) {
  return (a, b) => (a === b ? 0 : table[`${a}>${b}`] ?? null);
}
const A = { lat: 14.70001, lng: -17.44001, name: 'Boutique A', shopId: 'a' };
const B = { lat: 14.72001, lng: -17.46001, name: 'Boutique B', shopId: 'b' };
const C = { lat: 14.70201, lng: -17.44201, name: 'Boutique C', shopId: 'c' };
const client = { lat: 14.72301, lng: -17.46301 };
const kA = pointKey(A.lat, A.lng), kB = pointKey(B.lat, B.lng), kC = pointKey(C.lat, C.lng);

test('barème (13 déc. 2026) : 500 jusqu’à 1,2 km, 800 jusqu’à 2 km, puis +100 FCFA par km', () => {
  assert.equal(deliveryFeeForMeters(1), 500);
  assert.equal(deliveryFeeForMeters(1200), 500);
  assert.equal(deliveryFeeForMeters(1201), 800);
  assert.equal(deliveryFeeForMeters(2000), 800);
  assert.equal(deliveryFeeForMeters(2004), 800); // 800,4 → 800
  assert.equal(deliveryFeeForMeters(2005), 801); // 800,5 → 801
  assert.equal(deliveryFeeForMeters(3000), 900);
  assert.equal(deliveryFeeForMeters(4000), 1000);
  assert.equal(deliveryFeeForMeters(10000), 1600);
  // plafond : 4 000 FCFA maximum (24 déc. 2026)
  assert.equal(deliveryFeeForMeters(34000), 4000);
  assert.equal(deliveryFeeForMeters(33900), 3990);
  assert.equal(deliveryFeeForMeters(60000), 4000);
  assert.equal(deliveryFeeForMeters(500000), 4000);
  assert.equal(deliveryFeeForMeters(0), null);
  assert.equal(deliveryFeeForMeters(NaN), null);
});

test('A → C → B → client = 4 km = 1 000 FCFA, sans siège', () => {
  const dist = matrix({
    [`${kA}>${kC}`]: 800, [`${kC}>${kA}`]: 800, [`${kC}>${kB}`]: 2700, [`${kB}>${kC}`]: 2700,
    [`${kA}>${kB}`]: 3000, [`${kB}>${kA}`]: 3000, [`${kB}>client`]: 500, [`${kA}>client`]: 3300, [`${kC}>client`]: 3000,
  });
  const r = planRoute({ points: groupPickupPoints([A, B, C]), client, hubRequired: false, dist });
  assert.deepEqual(r.stops.map((s) => s.names[0] ?? s.kind), ['Boutique A', 'Boutique C', 'Boutique B', 'client']);
  assert.deepEqual(r.stops.map((s) => s.legMeters), [0, 800, 2700, 500]);
  assert.equal(r.totalMeters, 4000);
  assert.equal(r.feeFcfa, 1000);
});

test('le premier arrêt dépend du parcours complet, pas de l’ordre du panier', () => {
  // C est un meilleur départ que A ici : C → A → B → client est plus court.
  const dist = matrix({
    [`${kA}>${kC}`]: 900, [`${kC}>${kA}`]: 300, [`${kA}>${kB}`]: 2000, [`${kC}>${kB}`]: 2500,
    [`${kB}>${kA}`]: 2000, [`${kB}>${kC}`]: 2500, [`${kB}>client`]: 400, [`${kA}>client`]: 2600, [`${kC}>client`]: 3000,
  });
  const r = planRoute({ points: groupPickupPoints([A, B, C]), client, hubRequired: false, dist });
  assert.equal(r.stops[0].names[0], 'Boutique C');
  assert.equal(r.totalMeters, 300 + 2000 + 400);
});

test('même panier saisi dans deux ordres : même itinéraire, même prix', () => {
  const table = {};
  const ids = [kA, kB, kC, 'client'];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i !== j) table[`${ids[i]}>${ids[j]}`] = 700 + 37 * i + 53 * j; // asymétrique
  const dist = matrix(table);
  const r1 = planRoute({ points: groupPickupPoints([A, B, C]), client, hubRequired: false, dist });
  const r2 = planRoute({ points: groupPickupPoints([C, A, B]), client, hubRequired: false, dist });
  const r3 = planRoute({ points: groupPickupPoints([B, C, A]), client, hubRequired: false, dist });
  assert.deepEqual(r1, r2);
  assert.deepEqual(r1, r3);
});

test('plusieurs articles au même endroit = un seul arrêt', () => {
  const g = groupPickupPoints([A, { ...A, name: 'Boutique A bis', shopId: 'a2' }, B]);
  assert.equal(g.length, 2);
  assert.deepEqual(g.find((p) => p.key === kA).shopIds, ['a', 'a2']);
});

test('passage obligatoire au siège : boutiques optimisées → siège → client', () => {
  const hub = { lat: 14.74282, lng: -17.46635 };
  const dist = matrix({
    [`${kA}>${kC}`]: 800, [`${kC}>${kA}`]: 800, [`${kA}>${kB}`]: 3000, [`${kB}>${kA}`]: 3000, [`${kC}>${kB}`]: 2700, [`${kB}>${kC}`]: 2700,
    [`${kA}>hub`]: 6000, [`${kB}>hub`]: 3000, [`${kC}>hub`]: 5800, ['hub>client']: 2400,
  });
  const r = planRoute({ points: groupPickupPoints([A, B, C]), client, hub, hubRequired: true, dist });
  assert.equal(r.usesHub, true);
  assert.deepEqual(r.stops.map((s) => s.kind), ['pickup', 'pickup', 'pickup', 'hub', 'client']);
  assert.deepEqual(r.stops.map((s) => s.names[0] ?? s.kind), ['Boutique A', 'Boutique C', 'Boutique B', 'hub', 'client']);
  assert.equal(r.totalMeters, 800 + 2700 + 3000 + 2400);
  assert.equal(r.feeFcfa, deliveryFeeForMeters(8900));
});

test('commande à une seule boutique : boutique → client, sans siège', () => {
  const hub = { lat: 14.74282, lng: -17.46635 };
  const r = planRoute({ points: groupPickupPoints([A]), client, hub, hubRequired: true, dist: matrix({ [`${kA}>client`]: 1200 }) });
  assert.equal(r.usesHub, false);
  assert.deepEqual(r.stops.map((s) => s.kind), ['pickup', 'client']);
  assert.equal(r.feeFcfa, 500);
});

test('article déjà au siège : récupéré au passage, sans second arrêt', () => {
  const hub = { lat: 14.74282, lng: -17.46635 };
  const E = { lat: 14.74282, lng: -17.46635, name: 'Ezial Boutique', shopId: 'e' };
  const r = planRoute({ points: groupPickupPoints([A, E]), client, hub, hubRequired: true, dist: matrix({ [`${kA}>hub`]: 5000, ['hub>client']: 2000 }) });
  assert.deepEqual(r.stops.map((s) => s.kind), ['pickup', 'hub', 'client']);
  assert.deepEqual(r.stops[1].shopIds, ['e']);
  assert.equal(r.totalMeters, 7000);
});

test('distance manquante ou adresse manquante : devis à confirmer (null), jamais 0 km', () => {
  assert.equal(planRoute({ points: groupPickupPoints([A, B]), client, hubRequired: false, dist: matrix({ [`${kA}>${kB}`]: 100 }) }), null);
  assert.equal(groupPickupPoints([{ lat: null, lng: -17.4, name: 'X' }]), null);
  assert.equal(planRoute({ points: groupPickupPoints([A]), client, dist: () => 0 }), null);
});

test('reprise : collecte faite jamais redemandée, boutique en retard contournée, puis siège et client', () => {
  const stops = [
    { seq: 1, kind: 'pickup', shopIds: ['a'], supplierIds: [] },
    { seq: 2, kind: 'pickup', shopIds: ['c'], supplierIds: [] },
    { seq: 3, kind: 'pickup', shopIds: ['b'], supplierIds: [] },
    { seq: 4, kind: 'hub', shopIds: [], supplierIds: [] },
    { seq: 5, kind: 'client', shopIds: [], supplierIds: [] },
  ];
  assert.deepEqual(nextRouteStop(stops, { done: new Set([1]), ready: new Set([1, 3]) }), { seq: 3, waiting: false });
  assert.deepEqual(nextRouteStop(stops, { done: new Set([1, 3]), ready: new Set([1, 3]) }), { seq: 2, waiting: true });
  assert.deepEqual(nextRouteStop(stops, { done: new Set([1, 2, 3]), ready: new Set([1, 2, 3]) }), { seq: 4, waiting: false });
  assert.deepEqual(nextRouteStop(stops, { done: new Set([1, 2, 3]), ready: new Set(), outForDelivery: true }), { seq: 5, waiting: false });
});

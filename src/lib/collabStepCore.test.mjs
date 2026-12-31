import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collabSteps, readCollabState } from './collabStepCore.ts';
import { readTrackResult } from './guestCheckoutCore.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('étapes du colis offert : celles que la base accepte', () => {
  const sql = read('../../docs/sql/suivi-collab.sql');
  for (const s of collabSteps(false).slice(1)) assert.ok(sql.includes(`'${s.id}'`), s.id);
  for (const s of collabSteps(true).slice(1)) assert.ok(sql.includes(`'${s.id}'`), s.id);
  assert.equal(readCollabState(null), null);
  assert.deepEqual(readCollabState({ international: true, step: 'collecting' }), { international: true, step: 'collecting' });
});

test('page de suivi : étapes datées, délai et adresse de retrait', () => {
  const { order } = readTrackResult({ found: true, full: true, orderNumber: 'EZI-1', offered: true, items: [], shops: [], international: {
    status: 'available', city: 'Casablanca', country: 'Maroc', minDays: 3, maxDays: 7, incident: null,
    dates: { collecting: '2026-12-31T18:40:05Z', available: 'x', bizarre: 3 }, arrival: { address: 'Rue 12', phone: '+212600000000', note: null } } });
  assert.equal(order.offered, true);
  assert.equal(order.international.country, 'Maroc');
  assert.deepEqual(order.international.dates, { collecting: '2026-12-31T18:40:05Z' });
  assert.deepEqual(order.international.arrival, { address: 'Rue 12', phone: '+212600000000', note: null });
  const old = readTrackResult({ found: true, items: [], shops: [], international: { status: 'collecting', city: 'Paris' } }).order;
  assert.equal(old.offered, false);
  assert.equal(old.international.arrival, null);
  assert.deepEqual(old.international.dates, {});
});

test('suivi international visible par toutes, prix cachés pour un colis offert seulement', () => {
  const page = read('../components/guest/TrackOrder.tsx');
  assert.match(page, /<IntlTimeline /);
  assert.match(page, /!order\.offered && <span/);
});

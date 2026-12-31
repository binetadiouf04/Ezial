import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deliveryChangeMessage, deliveryChanges, editableDays, movedKm, openSlots } from './deliveryEditCore.ts';

const W = ['13h–15h', '15h–18h', '18h–20h'];
const base = { date: '2026-12-31', slot: '15h–18h', neighborhood: 'Sud Foire', address: 'Lonase', notes: '', lat: 14.7465, lng: -17.4614 };

test('créneaux : ceux déjà passés aujourd’hui ne sont plus proposés', () => {
  assert.deepEqual(openSlots('2026-12-30', W, Date.UTC(2026, 11, 30, 9)), W);
  assert.deepEqual(openSlots('2026-12-30', W, Date.UTC(2026, 11, 30, 15)), ['15h–18h', '18h–20h']);
  assert.deepEqual(openSlots('2026-12-31', W, Date.UTC(2026, 11, 30, 21)), W);
  assert.equal(editableDays(W, '', Date.UTC(2026, 11, 30, 21))[0], '2026-12-31');
  assert.equal(editableDays(W, '2026-12-29', Date.UTC(2026, 11, 30, 9))[0], '2026-12-29');
});

test('seulement ce qui a changé est envoyé ; jour et créneau vont ensemble', () => {
  assert.equal(deliveryChanges(base, { ...base, notes: '  ' }), null);
  assert.deepEqual(deliveryChanges(base, { ...base, slot: '18h–20h' }), { date: '2026-12-31', slot: '18h–20h' });
  assert.deepEqual(deliveryChanges(base, { ...base, address: 'Point E ', lat: 14.69, lng: -17.46 }), { address: 'Point E', lat: 14.69, lng: -17.46 });
});

test('distance et message', () => {
  assert.equal(movedKm(base, base), 0);
  assert.ok(Math.abs(movedKm(base, { ...base, lat: base.lat - 0.045 }) - 5) < 0.05);
  assert.equal(deliveryChangeMessage('Adja', base), 'Bonjour Adja, votre livraison Ezial est modifiée.\nQuand : jeudi 31 décembre · 15h–18h\nOù : Lonase, Sud Foire\nLe livreur vous appelle avant de passer.');
  assert.match(deliveryChangeMessage('Adja', { ...base, address: 'Sud Foire, Dakar' }), /\nOù : Sud Foire, Dakar\n/); // quartier jamais répété
  assert.match(deliveryChangeMessage('Adja', { ...base, date: '', slot: '' }), /Quand : dès que possible/);
});

test('base : réservé à l’administration, sans toucher au prix, au gain ni au téléphone ; mêmes créneaux que le site', () => {
  const sql = readFileSync(new URL('../../docs/sql/admin-modifier-livraison.sql', import.meta.url), 'utf8');
  const store = readFileSync(new URL('../store/AppContext.tsx', import.meta.url), 'utf8');
  assert.match(sql, /perform ezial_private\.assert_admin\(\);/);
  assert.match(sql, /revoke all on function [^;]+ from public, anon;/);
  const updates = sql.match(/update public\.[^;]+;/g).join('\n');
  assert.doesNotMatch(updates, /delivery_fee|total_amount|driver_earning|phone/);
  for (const w of W) { assert.ok(sql.includes(`'${w}'`)); assert.ok(store.includes(`'${w}'`)); }
});

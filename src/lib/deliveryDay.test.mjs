import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDeliveryDay, formatDeliveryWish, isNormalDeliveryDay, normalDayLabel, normalDeliveryDays } from './deliveryDay.ts';

test('jour de livraison : date du calendrier en clair, jamais décalée', () => {
  assert.equal(formatDeliveryDay('2026-11-22'), 'dimanche 22 novembre');
  assert.equal(formatDeliveryDay('2026-12-31'), 'jeudi 31 décembre');
  assert.equal(formatDeliveryDay('2026-02-30'), '2026-02-30'); // date impossible : laissée telle quelle
  assert.equal(formatDeliveryDay('demain'), 'demain');
  assert.equal(formatDeliveryDay(null), '');
  assert.equal(formatDeliveryWish('2026-11-22', '09h–12h'), 'dimanche 22 novembre · 09h–12h');
  assert.equal(formatDeliveryWish(null, '09h–12h'), '09h–12h');
});

test('livraison normale : à partir de demain à Dakar, jamais aujourd’hui ni un jour passé', () => {
  // 27 déc. 19h30 à New York = 28 déc. 00h30 à Dakar : demain est le 29.
  const now = Date.parse('2026-12-28T00:30:00Z');
  const days = normalDeliveryDays(now);
  assert.equal(days[0], '2026-12-29');
  assert.equal(days.length, 30);
  assert.equal(days[29], '2027-01-27');
  for (const bad of ['2026-12-28', '2026-12-27', '2027-06-01', '', null, undefined]) assert.equal(isNormalDeliveryDay(bad, now), false, String(bad));
  assert.equal(isNormalDeliveryDay('2026-12-29', now), true);
  assert.equal(isNormalDeliveryDay('2026-12-28', Date.parse('2026-12-27T23:59:00Z')), true);
  assert.equal(normalDayLabel('2026-12-29', now), 'Demain · mardi 29 décembre');
  assert.equal(normalDayLabel('2026-12-30', now), 'mercredi 30 décembre');
});

test('créneaux : première heure à 13h, en livraison normale comme urgente (30 déc. 2026)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../store/AppContext.tsx'), /deliveryWindows = \['13h–15h', '15h–18h', '18h–20h'\]/);
  assert.match(read('../pages/CheckoutPage.tsx'), /C’est un souhait, pas une heure garantie\./);
  const sql = read('../../docs/sql/creneaux-a-partir-de-13h.sql');
  assert.deepEqual([...sql.matchAll(/"label":"([^"]+)"/g)].map((m) => m[1]), ['13h–15h', '15h–18h', '18h–20h']);
});

test('délai avant le créneau : 4 h en urgente, au moins 8 h en normale (30 déc. 2026)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../../docs/sql/creneaux-a-partir-de-13h.sql', import.meta.url), 'utf8');
  assert.match(sql, /min_lead_minutes = 240/);
  const slots = [...sql.matchAll(/"start":"(\d+):00","end":"\d+:00","cutoff":"(\d+):00"/g)];
  assert.equal(slots.length, 3);
  for (const [, start, cutoff] of slots) assert.equal(Number(start) - Number(cutoff), 4);
  // Pire cas en normale : commande à 23h59, premier créneau du lendemain à 13h.
  const late = Date.UTC(2026, 11, 30, 23, 59);
  const first = Date.parse(`${normalDeliveryDays(late)[0]}T13:00:00Z`);
  assert.ok(first - late >= 8 * 3_600_000);
});

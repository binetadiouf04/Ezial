import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Appareil réglé au Canada : l'admin doit quand même afficher l'heure de Dakar.
process.env.TZ = 'America/Toronto';
const { DAKAR_TZ, dakarLocalToIso, dakarMonthStartIso, sameDakarDay } = await import('./dakarTime.ts');

test("une commande passée à 01h00 à Dakar s'affiche 01:00, le bon jour, depuis le Canada", () => {
  const d = new Date('2026-12-28T01:00:00Z');
  assert.equal(d.getHours(), 20, "l'appareil de test est bien en heure du Canada");
  const s = d.toLocaleString('fr-FR', { timeZone: DAKAR_TZ, day: '2-digit', hour: '2-digit', minute: '2-digit' });
  assert.match(s, /28.*01:00/);
});

test('une heure saisie dans l’admin est comprise comme une heure de Dakar', () => {
  assert.equal(dakarLocalToIso('2026-12-29T18:30'), '2026-12-29T18:30:00.000Z');
  assert.equal(dakarLocalToIso(''), null);
  assert.equal(dakarLocalToIso('2026-13-45T18:30'), null);
});

test('mois et jour en cours suivent Dakar', () => {
  assert.equal(dakarMonthStartIso(new Date('2027-01-01T02:00:00Z')), '2027-01-01T00:00:00.000Z');
  assert.equal(sameDakarDay(new Date('2026-12-28T01:00:00Z'), new Date('2026-12-28T23:00:00Z')), true);
  assert.equal(sameDakarDay(new Date('2026-12-27T23:00:00Z'), new Date('2026-12-28T01:00:00Z')), false);
  assert.equal(sameDakarDay(new Date(''), new Date()), false);
});

test("aucune date de l'espace admin, boutique ou livreur ne dépend du fuseau de l'appareil", () => {
  const root = fileURLToPath(new URL('../pro', import.meta.url));
  const bad = [];
  for (const rel of readdirSync(root, { recursive: true })) {
    if (!/\.tsx?$/.test(rel)) continue;
    readFileSync(join(root, rel), 'utf8').split('\n').forEach((line, i) => {
      const isDate = /toLocale(Date|Time)String\(/.test(line)
        || /toLocaleString\([^)]*(day|hour|dateStyle|timeStyle|month):/.test(line)
        || /new Date\([^)]*\)\.toLocaleString\(/.test(line);
      if (isDate && !line.includes('timeZone')) bad.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

// Taux BCE → FCFA. Lancer : npm run test:security
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEcbDaily, xofPerUnit, isStale } from './fxEcb.ts';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<gesmes:Envelope xmlns:gesmes="http://www.gesmes.org/xml/2002-08-01" xmlns="http://www.ecb.int/vocabulary/2002-08-01/eurofxref">
  <gesmes:subject>Reference rates</gesmes:subject>
  <Cube>
    <Cube time='2026-11-30'>
      <Cube currency='USD' rate='1.0512'/>
      <Cube currency='CAD' rate='1.4710'/>
      <Cube currency='GBP' rate='0.8301'/>
    </Cube>
  </Cube>
</gesmes:Envelope>`;

test('lit la date et les taux du fichier quotidien', () => {
  const r = parseEcbDaily(XML);
  assert.equal(r.date, '2026-11-30');
  assert.equal(r.rates.CAD, 1.471);
  assert.equal(r.rates.USD, 1.0512);
});

test('CAD → FCFA par la parité fixe 655,957', () => {
  assert.equal(xofPerUnit('CAD', 1.471), Math.round((655.957 / 1.471) * 1e6) / 1e6);
  assert.ok(Math.abs(xofPerUnit('CAD', 1.471) - 445.926) < 0.01);
});

test('taux absent ou invraisemblable : refusé', () => {
  assert.equal(xofPerUnit('CAD', undefined), null);
  assert.equal(xofPerUnit('CAD', 0), null);
  assert.equal(xofPerUnit('CAD', 14.71), null);
  assert.equal(xofPerUnit('CAD', 0.147), null);
  assert.equal(xofPerUnit('CAD', Number.NaN), null);
});

test('fichier vide ou modifié : aucun taux', () => {
  assert.deepEqual(parseEcbDaily('<html>Erreur</html>'), { date: null, rates: {} });
});

test('publication trop ancienne ou datée du futur : ignorée', () => {
  const now = new Date('2026-12-01T17:00:00Z');
  assert.equal(isStale('2026-11-30', now), false);
  assert.equal(isStale('2026-11-27', now), false); // vendredi, lu le lundi
  assert.equal(isStale('2026-11-20', now), true);
  assert.equal(isStale('2026-12-05', now), true);
  assert.equal(isStale(null, now), true);
});

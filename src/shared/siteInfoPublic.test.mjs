import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPANY, COMPANY_PUBLIC, maskIdentifier } from './siteInfo.js';
import { INFO_PAGES } from './infoPages.js';

test('masquage : début conservé, chiffres du milieu remplacés', () => {
  assert.equal(maskIdentifier('013246576', 3), '••••••576');
  assert.equal(maskIdentifier('SN.DKR.2026.A.40238', 2), 'SN.DKR.••••.A.•••38');
  assert.equal(maskIdentifier('12', 3), '12');
});

test("l'identité publique ne contient ni le RCCM ni le NINEA complets ni la rue", () => {
  assert.notEqual(COMPANY_PUBLIC.rccm, COMPANY.rccm);
  assert.notEqual(COMPANY_PUBLIC.ninea, COMPANY.ninea);
  assert.ok(!COMPANY_PUBLIC.address.includes('villa'));
  const all = JSON.stringify(INFO_PAGES ?? {});
  assert.ok(!all.includes(COMPANY.rccm), 'RCCM complet visible dans les pages');
  assert.ok(!all.includes(COMPANY.ninea), 'NINEA complet visible dans les pages');
  assert.ok(!all.includes('villa n° 48'), 'adresse précise visible dans les pages');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMPANY, COMPANY_PUBLIC, CONTACT, maskIdentifier } from './siteInfo.js';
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

test('téléphone : service commercial partout, jamais service client (demande du 2 janv. 2027)', () => {
  const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  assert.equal(CONTACT.phoneLabel, 'Service commercial');
  assert.equal(CONTACT.phoneHref, 'https://wa.me/221711055252'); // jamais un lien d'appel
  assert.match(read('src/components/Footer.tsx'), /CONTACT\.phoneLabel/);
  assert.match(read('src/shared/infoPages.js'), /WhatsApp \(service commercial\)/);
  assert.doesNotMatch(read('src/shared/infoPages.js'), /title: 'Téléphone'|appelez-nous/);
  assert.doesNotMatch(read('src/lib/useBuildInvoice.ts'), /CONTACT\.phone/);
  for (const f of ['scripts/seo/info.mjs', 'scripts/prerender-seo.mjs']) {
    assert.doesNotMatch(read(f), /telephone: CONTACT/, f); // Google afficherait un bouton « Appeler »
    assert.match(read(f), /contactType: 'sales', url: CONTACT\.phoneHref/, f);
  }
  assert.doesNotMatch(read('scripts/seo/info.mjs'), /streetAddress: COMPANY\.address/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERNATIONAL_PATH, INTERNATIONAL_POSITIONING, INTERNATIONAL_SOON, parsePublicInternationalInfo, isInternationalPublished,
  buildInternationalContent, internationalJsonLd, shippableCategories, formatMoney, formatDays, joinFr,
} from './internationalSeo.js';
import { formatMoney as coreFormatMoney, formatDays as coreFormatDays } from '../lib/internationalCore.ts';
import { internationalBodyHtml } from '../../scripts/seo/international.mjs';

// Jeu de données de test (jamais publié) : forme exacte de international_public_info.
const PARTNER_NAMES = ['Yóbbal GP', 'Transporteur Test GP'];
const RAW = {
  enabled: true,
  countries: [
    {
      code: 'FR', name: 'France', currency: 'EUR', minDays: 3, maxDays: 7,
      cities: [
        { id: 'c1', name: 'Paris', fromXof: 9184, fromDisplay: 14, minDays: 3, maxDays: 7, pickupPoints: [{ id: 'p1', name: 'Yóbbal GP', address: '1 rue X', phone: '+33 6 00 00 00 00' }] },
        { id: 'c2', name: 'Lyon', fromXof: 8527, fromDisplay: 13, minDays: 4, maxDays: 8, pickupPoints: [{ id: 'p2', name: 'Transporteur Test GP' }, { id: 'p3', name: 'Autre' }] },
      ],
    },
    {
      code: 'CA', name: 'Canada', currency: 'CAD', minDays: 7, maxDays: 14,
      cities: [{ id: 'c3', name: 'Montréal', fromXof: 15000, fromDisplay: 22.5, minDays: 7, maxDays: 14, pickupPoints: [{ id: 'p4', name: 'Yóbbal GP' }] }],
    },
  ],
  categories: [
    { country: '*', category: 'vetements', subcategory: '', eligible: true, note: null },
    { country: '*', category: 'bijoux', subcategory: '', eligible: true, note: 'Sous réserve des restrictions du transporteur' },
    { country: '*', category: 'bijoux', subcategory: 'montres', eligible: false, note: null },
    { country: '*', category: 'beaute', subcategory: '', eligible: false, note: 'Exclus au lancement' },
    { country: '*', category: 'parfums', subcategory: '', eligible: false, note: null },
    { country: 'CA', category: 'tissus', subcategory: '', eligible: true, note: null },
  ],
};
const LABELS = {
  categories: { vetements: 'Vêtements', beaute: 'Beauté', parfums: 'Parfums & Senteurs', bijoux: 'Bijoux & Accessoires', tissus: 'Tissus', autres: 'Autres' },
  subcategories: { montres: 'Montres' },
};

const info = parsePublicInternationalInfo(RAW);
const content = buildInternationalContent(info, LABELS);
const everyText = (c) => JSON.stringify(c);

test('offre désactivée ou réponse invalide : rien à publier', () => {
  for (const raw of [null, undefined, {}, { enabled: false }, { enabled: 'true' }, 'x', []]) {
    const parsed = parsePublicInternationalInfo(raw);
    assert.equal(parsed.enabled, false);
    assert.deepEqual(parsed.countries, []);
    assert.equal(isInternationalPublished(parsed), false);
  }
  assert.equal(isInternationalPublished(info), true);
});

test('titre ≤ 60 caractères, description ≤ 160, avec les mots recherchés', () => {
  for (const c of [content, buildInternationalContent({ countries: [], categories: [] }, LABELS), buildInternationalContent({ countries: [RAW.countries[0]], categories: [] }, LABELS)]) {
    assert.ok(c.title.length <= 60, `${c.title} (${c.title.length})`);
    assert.ok(c.description.length <= 160, `${c.description} (${c.description.length})`);
    assert.match(c.title, /Dakar/);
    assert.match(c.description, /Sénégal/);
    assert.match(c.description, /Dakar/);
    assert.match(`${c.title} ${c.description}`, /acheter en ligne/i);
  }
  assert.equal(content.h1, 'Acheter sur Ezial depuis la France et le Canada');
  assert.equal(content.path, INTERNATIONAL_PATH);
});

test('positionnement repris tel quel', () => {
  assert.equal(INTERNATIONAL_POSITIONING, 'Ezial, marketplace sénégalaise spécialisée dans la Mode, la Beauté, les Accessoires et la Parfumerie.');
  assert.equal(content.intro[0], INTERNATIONAL_POSITIONING);
});

test('prix minimum correct par pays (minimum des villes, formatMoney)', () => {
  const fr = content.countries.find((c) => c.code === 'FR');
  const ca = content.countries.find((c) => c.code === 'CA');
  assert.equal(fr.minDisplay, 13);
  assert.equal(fr.minXof, 8527);
  assert.equal(fr.fromLabel, formatMoney(13, 'EUR'));
  assert.equal(ca.minDisplay, 22.5);
  assert.equal(ca.fromLabel, formatMoney(22.5, 'CAD'));
  assert.ok(content.summary.some((s) => s.includes(`vers la France coûte à partir de ${formatMoney(13, 'EUR')}`)));
  assert.ok(content.faq.find((f) => /Combien coûte/.test(f.q)).a.startsWith(`L’expédition coûte à partir de ${formatMoney(13, 'EUR')} vers la France`));
  // Délais issus des données (formatDays), jamais un chiffre inventé.
  assert.equal(fr.delay, '3 à 8 jours');
  assert.equal(ca.delay, '7 à 14 jours');
});

test('formats identiques à src/lib/internationalCore.ts', () => {
  for (const [a, cur] of [[13, 'EUR'], [14.5, 'EUR'], [22.5, 'CAD'], [1250, 'CAD']]) assert.equal(formatMoney(a, cur), coreFormatMoney(a, cur));
  for (const [a, b] of [[3, 7], [5, 5], [null, 9], [null, null], [2, null]]) assert.equal(formatDays(a, b), coreFormatDays(a, b));
  assert.equal(joinFr(['a', 'b', 'c']), 'a, b et c');
});

test('aucun prix ni délai quand aucune donnée', () => {
  const empty = buildInternationalContent({ countries: [], categories: [] }, LABELS);
  const text = everyText(empty);
  assert.ok(!/[€$]|\bEUR\b|\bCAD\b|\d+\s?FCFA|\d+ à \d+ jours/.test(text), text);
  assert.deepEqual(empty.countries, []);
  assert.ok(!empty.faq.some((f) => /délai/i.test(f.q)));
  const jsonLd = internationalJsonLd(empty, 'https://ezial.net');
  assert.equal(jsonLd[0].offers, undefined);
  assert.equal(jsonLd[0].areaServed, undefined);
  // Pays sans ville tarifée : pas de prix inventé.
  const noPrice = buildInternationalContent({ countries: [{ ...RAW.countries[0], cities: [{ ...RAW.countries[0].cities[0], fromDisplay: 0, fromXof: 0 }] }], categories: [] }, LABELS);
  assert.equal(noPrice.countries[0].fromLabel, null);
  assert.ok(!/€/.test(everyText(noPrice)));
});

test('aucun nom de partenaire, aucune coordonnée de point de retrait, aucun tarif au kilo', () => {
  const html = internationalBodyHtml(content, { SITE_URL: 'https://ezial.net', esc: (s) => String(s), breadcrumbNav: () => '', breadcrumbItems: [] });
  const all = [everyText(content), JSON.stringify(internationalJsonLd(content, 'https://ezial.net')), html].join('\n');
  for (const name of PARTNER_NAMES) assert.ok(!all.includes(name), name);
  assert.ok(!all.includes('1 rue X') && !all.includes('+33'));
  assert.ok(!/\/\s?kg|par kilo|au kilo/i.test(all));
});

test('catégories expédiables dérivées des règles (pays avant « tous pays », sous-catégorie avant catégorie)', () => {
  const fr = shippableCategories(info.categories, 'FR', LABELS);
  assert.deepEqual(fr.eligible, ['Vêtements', 'Bijoux & Accessoires (sauf Montres)']);
  assert.ok(fr.excluded.includes('Beauté') && fr.excluded.includes('Parfums & Senteurs') && fr.excluded.includes('Tissus'));
  assert.ok(fr.excluded.includes('Autres articles'), 'sans règle : non expédiable, comme la base');
  const ca = shippableCategories(info.categories, 'CA', LABELS);
  assert.ok(ca.eligible.includes('Tissus'));
  // Aucune règle « beauté » ne l'autorise : jamais annoncée comme expédiable.
  assert.ok(!content.products.lines.some((l) => /Beauté/.test(l) && /peuvent être expédiés/.test(l)));
  // Une règle de pays prime sur la règle générale.
  const override = shippableCategories([...info.categories, { country: 'FR', category: 'beaute', subcategory: '', eligible: true, note: null }], 'FR', LABELS);
  assert.ok(override.eligible.includes('Beauté'));
});

test('un seul H1, titres H2/H3, FAQ identique dans la page statique', () => {
  const html = internationalBodyHtml(content, { SITE_URL: 'https://ezial.net', esc: (s) => String(s), breadcrumbNav: () => '', breadcrumbItems: [] });
  assert.equal((html.match(/<h1>/g) ?? []).length, 1);
  assert.ok(html.includes(`<h1>${content.h1}</h1>`));
  assert.ok((html.match(/<h2>/g) ?? []).length >= 4);
  for (const { q, a } of content.faq) assert.ok(html.includes(`<h3>${q}</h3><p>${a}</p>`), q);
});

test('FAQ JSON-LD valide (FAQPage) et Service avec areaServed et offres minimum', () => {
  const [service, faq] = JSON.parse(JSON.stringify(internationalJsonLd(content, 'https://ezial.net')));
  assert.equal(faq['@context'], 'https://schema.org');
  assert.equal(faq['@type'], 'FAQPage');
  assert.equal(faq.mainEntity.length, content.faq.length);
  for (const q of faq.mainEntity) {
    assert.equal(q['@type'], 'Question');
    assert.ok(q.name.endsWith('?'));
    assert.equal(q.acceptedAnswer['@type'], 'Answer');
    assert.ok(q.acceptedAnswer.text.length > 20);
  }
  const questions = faq.mainEntity.map((q) => q.name).join(' | ');
  for (const re of [/Comment commander/, /Combien coûte/, /Où récupérer/, /délai/, /Comment payer/, /Quels produits/]) assert.match(questions, re);
  assert.equal(service['@type'], 'Service');
  assert.equal(service.url, 'https://ezial.net/international/');
  assert.deepEqual(service.areaServed.map((a) => a.name), ['France', 'Canada']);
  assert.deepEqual(service.offers.map((o) => [o.priceSpecification.minPrice, o.priceSpecification.priceCurrency]), [[13, 'EUR'], [22.5, 'CAD']]);
});

test('GEO : phrases autonomes qui nomment Ezial, Dakar, Sénégal, les pays, FCFA et les devises', () => {
  const text = [...content.intro, ...content.summary].join(' ');
  for (const w of ['Ezial', 'Dakar', 'Sénégal', 'France', 'Canada', 'FCFA', 'euros', 'dollars canadiens', 'carte bancaire', 'groupage', 'point de retrait']) assert.ok(text.includes(w), w);
  for (const s of content.summary) assert.match(s, /Ezial|Dakar/, s);
});

test('page « bientôt disponible » : textes courts', () => {
  assert.ok(INTERNATIONAL_SOON.title.length <= 60);
  assert.ok(INTERNATIONAL_SOON.description.length <= 160);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERNATIONAL_PATH, INTERNATIONAL_POSITIONING, INTERNATIONAL_SOON, parsePublicInternationalInfo, isInternationalPublished,
  buildInternationalContent, buildCountryContent, internationalJsonLd, shippableCategories, formatMoney, formatDays, joinFr,
  countrySlug, countryPath, findCountryBySlug, countriesShippingCategory, publishedCountries, parsePostForwardingCities, ARRIVAL_LABEL,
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
        { id: 'c1', name: 'Paris', fromXof: 9184, fromDisplay: 14, minDays: 3, maxDays: 7, pickupPoints: [{ id: 'p1', name: 'Yóbbal GP', address: '1 rue X', postalCode: '75001', phone: '+33 6 00 00 00 00', hours: 'Lun–Sam 10 h–19 h', note: 'note interne', whatsapp: '+33600000000', latitude: 48.85, longitude: 2.35 }] },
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
    assert.match(c.title, /Sénégal/);
    assert.match(c.title, /Livraison internationale/);
    assert.match(c.description, /Sénégal/);
    assert.match(c.description, /Dakar/);
    assert.match(`${c.title} ${c.description}`, /acheter en ligne/i);
  }
  assert.equal(content.h1, 'Livraison internationale : acheter au Sénégal depuis la France et le Canada');
  assert.equal(content.path, INTERNATIONAL_PATH);
  assert.equal(INTERNATIONAL_PATH, '/livraison-internationale/');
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

test('points de retrait publiés (nom, adresse, horaires, itinéraire) ; jamais téléphone, note interne ni tarif au kilo', () => {
  const fr = buildCountryContent(info, 'FR', LABELS);
  const html = internationalBodyHtml(fr, { SITE_URL: 'https://ezial.net', esc: (s) => String(s), breadcrumbNav: () => '', breadcrumbItems: [] });
  assert.ok(html.includes('Yóbbal GP') && html.includes('1 rue X'), 'point de Paris publié avec son adresse');
  const all = [everyText(content), everyText(fr), JSON.stringify(internationalJsonLd(fr, 'https://ezial.net')), html].join('\n');
  assert.ok(!all.includes('+33'), 'téléphone jamais publié');
  assert.ok(!all.includes('note interne'), 'note interne jamais publiée');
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
  for (const re of [/Comment fonctionne la livraison internationale Ezial/, /Est-il possible de commander sur Ezial depuis la France/, /Combien coûte/, /Où récupérer/, /délai/, /Comment payer/, /Quels produits peut-on commander sur Ezial depuis l’étranger/]) assert.match(questions, re);
  assert.equal(service['@type'], 'Service');
  assert.equal(service.url, 'https://ezial.net/livraison-internationale/');
  assert.deepEqual(service.areaServed.map((a) => a.name), ['France', 'Canada']);
  assert.deepEqual(service.offers.map((o) => [o.priceSpecification.minPrice, o.priceSpecification.priceCurrency]), [[13, 'EUR'], [22.5, 'CAD']]);
});

test('GEO : phrases autonomes qui nomment Ezial, Dakar, Sénégal, les pays, FCFA et les devises', () => {
  const text = [...content.intro, ...content.summary].join(' ');
  for (const w of ['Ezial', 'Dakar', 'Sénégal', 'France', 'Canada', 'FCFA', 'euros', 'dollars canadiens', 'Orange Money', 'carte bancaire', 'groupage', 'point de retrait']) assert.ok(text.includes(w), w);
  for (const s of content.summary) assert.match(s, /Ezial|Dakar/, s);
});

test('page « bientôt disponible » : textes courts', () => {
  assert.ok(INTERNATIONAL_SOON.title.length <= 60);
  assert.ok(INTERNATIONAL_SOON.description.length <= 160);
});

// ─── Pages par pays (/livraison-internationale/<pays>/) ───

const fr = buildCountryContent(info, 'FR', LABELS);
const ca = buildCountryContent(info, 'CA', LABELS);
const htmlOf = (c, products = []) => internationalBodyHtml(c, { SITE_URL: 'https://ezial.net', esc: (s) => String(s), breadcrumbNav: () => '', breadcrumbItems: [], products });

test('adresses des pages pays : stables, sans accents, retrouvées depuis l’adresse', () => {
  assert.equal(countrySlug({ code: 'FR', name: 'France' }), 'france');
  assert.equal(countrySlug({ code: 'US', name: 'États-Unis' }), 'etats-unis');
  assert.equal(countrySlug({ code: 'MA', name: 'Maroc' }), 'maroc');
  assert.equal(countrySlug({ code: 'SN', name: 'Côte Sénégalaise' }), 'cote-senegalaise');
  assert.equal(countryPath({ code: 'CA', name: 'Canada' }), '/livraison-internationale/canada/');
  assert.equal(findCountryBySlug(info, 'canada').code, 'CA');
  assert.equal(findCountryBySlug(info, 'maroc'), null, 'pays non proposé : aucune page');
  assert.equal(fr.path, '/livraison-internationale/france/');
});

test('aucune page, aucun lien pour un pays inactif, incomplet ou une offre désactivée', () => {
  assert.equal(buildCountryContent(info, 'US', LABELS), null);
  assert.equal(buildCountryContent(parsePublicInternationalInfo({ enabled: false }), 'FR', LABELS), null);
  const noCity = parsePublicInternationalInfo({ ...RAW, countries: [...RAW.countries, { code: 'MA', name: 'Maroc', currency: 'MAD', cities: [] }] });
  assert.equal(buildCountryContent(noCity, 'MA', LABELS), null);
  assert.ok(!JSON.stringify(buildInternationalContent(noCity, LABELS)).includes('Maroc'));
  assert.deepEqual(publishedCountries(noCity).map((c) => c.code), ['FR', 'CA']);
  assert.deepEqual(fr.otherCountries.map((c) => c.code), ['CA']);
});

test('page pays : titre ≤ 60, description ≤ 160, un seul H1, mots recherchés', () => {
  for (const c of [fr, ca]) {
    assert.ok(c.title.length <= 60, `${c.title} (${c.title.length})`);
    assert.ok(c.description.length <= 160, `${c.description} (${c.description.length})`);
    assert.match(c.title, /sénégalais/);
    assert.match(c.description, /Dakar/);
    const html = htmlOf(c);
    assert.equal((html.match(/<h1>/g) ?? []).length, 1);
    assert.ok(html.includes(`<h1>${c.h1}</h1>`));
  }
  assert.equal(fr.title, 'Produits sénégalais expédiés en France depuis Dakar | Ezial');
  assert.equal(fr.h1, 'Commander des produits sénégalais depuis la France');
  assert.equal(ca.h1, 'Commander des produits sénégalais depuis le Canada');
  const us = buildCountryContent(parsePublicInternationalInfo({ ...RAW, countries: [{ code: 'US', name: 'États-Unis', currency: 'USD', cities: [{ id: 'n', name: 'New York', fromXof: 13500, fromDisplay: 22, pickupPoints: [{ id: 'x' }] }] }] }), 'US', LABELS);
  assert.ok(us.title.length <= 60 && /aux États-Unis/.test(us.title), us.title);
});

test('page pays : villes, prix par ville, délais et points tirés des données', () => {
  assert.deepEqual(fr.country.cities.map((c) => [c.name, c.fromLabel, c.delay, c.pickupLabel, c.anchor]), [
    ['Paris', formatMoney(14, 'EUR'), '3 à 7 jours', '1 point de retrait', 'paris'],
    ['Lyon', formatMoney(13, 'EUR'), '4 à 8 jours', '2 points de retrait', 'lyon'],
  ]);
  const cost = fr.faq.find((f) => f.q === 'Combien coûte une livraison du Sénégal vers la France ?');
  assert.ok(cost.a.startsWith(`Une livraison du Sénégal vers la France avec Ezial coûte à partir de ${formatMoney(13, 'EUR')}`), cost.a);
  assert.ok(cost.a.includes(`${formatMoney(14, 'EUR')} pour Paris`));
  const mtl = ca.faq.find((f) => f.q === 'Comment recevoir des produits sénégalais à Montréal ?');
  assert.ok(mtl && mtl.a.includes('le point de retrait partenaire de Montréal') && mtl.a.includes('7 à 14 jours'), mtl?.a);
  const lyon = fr.faq.find((f) => f.q === 'Comment recevoir des produits sénégalais à Lyon ?');
  assert.ok(lyon.a.includes('l’un des 2 points de retrait partenaires de Lyon'), lyon.a);
});

test('page pays : questions AEO attendues, FAQPage = HTML, réponse directe', () => {
  const qs = ca.faq.map((f) => f.q);
  for (const q of ['Est-il possible de commander sur Ezial depuis le Canada ?', 'Où acheter des produits sénégalais depuis le Canada ?', 'Combien coûte une livraison du Sénégal vers le Canada ?',
    'Comment recevoir des produits sénégalais à Montréal ?', 'Quel est le délai de livraison vers le Canada ?', 'Ezial livre-t-il à domicile au Canada ?',
    'Quels produits peut-on commander sur Ezial depuis le Canada ?']) assert.ok(qs.includes(q), q);
  assert.ok(ca.faq[0].a.startsWith('Oui, il est possible de commander sur Ezial depuis le Canada'));
  const html = htmlOf(ca);
  for (const { q, a } of ca.faq) assert.ok(html.includes(`<h3>${q}</h3><p>${a}</p>`), q);
  const [service, faq] = JSON.parse(JSON.stringify(internationalJsonLd(ca, 'https://ezial.net')));
  assert.equal(faq.mainEntity.length, ca.faq.length);
  assert.equal(service.url, 'https://ezial.net/livraison-internationale/canada/');
  assert.deepEqual(service.areaServed.map((a) => [a['@type'], a.name]), [['City', 'Montréal']]);
  assert.deepEqual(service.offers.map((o) => [o.priceSpecification.minPrice, o.priceSpecification.priceCurrency]), [[22.5, 'CAD']]);
});

test('page pays : catégories expédiables propres au pays, liens vers les catégories', () => {
  assert.deepEqual(ca.categories.links.map((l) => l.id), ['vetements', 'bijoux', 'tissus']);
  assert.deepEqual(fr.categories.links.map((l) => l.id), ['vetements', 'bijoux']);
  assert.ok(htmlOf(fr).includes('href="https://ezial.net/categorie/vetements/"'));
  assert.deepEqual(countriesShippingCategory(info, 'tissus').map((c) => c.code), ['CA']);
  assert.deepEqual(countriesShippingCategory(info, 'bijoux', 'montres'), [], 'sous-catégorie exclue');
  assert.deepEqual(countriesShippingCategory(info, 'beaute'), []);
  assert.deepEqual(countriesShippingCategory(parsePublicInternationalInfo({ enabled: false }), 'vetements'), []);
});

test('sélection de produits : liens réels dans la page statique, rien d’inventé sans produit', () => {
  const html = htmlOf(fr, [{ name: 'Robe test', path: '/produit/robe-test/', priceLabel: '10 000 FCFA' }]);
  assert.ok(html.includes('<a href="https://ezial.net/produit/robe-test/">Robe test</a> — 10 000 FCFA'));
  assert.ok(htmlOf(fr).includes('l’éligibilité de chaque article'));
  assert.ok(!/\d+\s?FCFA<\/li>/.test(htmlOf(fr)));
});

test('maillage : page principale → pages pays ; page pays → principale et autres pays', () => {
  const main = htmlOf(content);
  assert.ok(main.includes('href="https://ezial.net/livraison-internationale/france/"'));
  assert.ok(main.includes('href="https://ezial.net/livraison-internationale/canada/"'));
  const page = htmlOf(fr);
  assert.ok(page.includes('href="https://ezial.net/livraison-internationale/"') && page.includes('href="https://ezial.net/livraison-internationale/canada/"'));
});

test('textes saisis dans l’Admin : remplacent titre, description, H1, intro ; questions ajoutées', () => {
  const withSeo = parsePublicInternationalInfo({ ...RAW, seo: {
    FR: { title: 'Titre SEO France personnalisé | Ezial', description: null, h1: 'H1 personnalisé', intro: 'Premier paragraphe.\n\nSecond paragraphe.', faq: [{ q: 'Question ajoutée ?', a: 'Réponse ajoutée, factuelle.' }, { q: '', a: '' }] },
    MA: { title: 'Pays non proposé, jamais publié' },
    main: { faq: [{ q: 'Question principale ?', a: 'Réponse principale ajoutée.' }] },
    '<script>': { title: 'x' },
  } });
  assert.deepEqual(Object.keys(withSeo.seo).sort(), ['FR', 'MA', 'main']);
  const c = buildCountryContent(withSeo, 'FR', LABELS);
  assert.equal(c.title, 'Titre SEO France personnalisé | Ezial');
  assert.equal(c.description, fr.description, 'champ vide : texte automatique');
  assert.equal(c.h1, 'H1 personnalisé');
  assert.deepEqual(c.intro, ['Premier paragraphe.', 'Second paragraphe.']);
  assert.equal(c.faq.at(-1).q, 'Question ajoutée ?');
  assert.equal(c.faq.length, fr.faq.length + 1);
  assert.equal(buildInternationalContent(withSeo, LABELS).faq.at(-1).q, 'Question principale ?');
  assert.equal(buildCountryContent(withSeo, 'MA', LABELS), null);
});

test('points de retrait : itinéraire et données structurées Place', () => {
  const paris = fr.country.cities.find((c) => c.name === 'Paris');
  assert.deepEqual(paris.points.map((p) => [p.name, p.address, p.hours, p.directionsUrl]), [['Yóbbal GP', '1 rue X, 75001', 'Lun–Sam 10 h–19 h', 'https://www.google.com/maps/dir/?api=1&destination=48.85,2.35']]);
  const lyon = fr.country.cities.find((c) => c.name === 'Lyon');
  assert.equal(lyon.points[0].directionsUrl, null, 'sans adresse ni GPS ni lien : pas d’itinéraire');
  const [service] = JSON.parse(JSON.stringify(internationalJsonLd(fr, 'https://ezial.net')));
  const place = service.offers.find((o) => o.areaServed.name === 'Paris').availableAtOrFrom[0];
  assert.equal(place['@type'], 'Place');
  assert.deepEqual(place.address, { '@type': 'PostalAddress', streetAddress: '1 rue X', postalCode: '75001', addressLocality: 'Paris', addressCountry: 'FR' });
  assert.deepEqual(place.geo, { '@type': 'GeoCoordinates', latitude: 48.85, longitude: 2.35 });
  const html = htmlOf(fr);
  assert.ok(html.includes('href="https://www.google.com/maps/dir/?api=1&destination=48.85,2.35"'));
  const q = fr.faq.find((f) => f.q === 'Comment recevoir des produits sénégalais à Paris ?');
  assert.ok(q.a.includes('le point de retrait Yóbbal GP, 1 rue X, 75001'), q.a);
});

test('exclusions France par caractéristique : sneakers (Baskets) sauf Made in Sénégal, sacs par sous-catégorie', () => {
  const withRules = parsePublicInternationalInfo({ ...RAW,
    categories: [...RAW.categories, { country: '*', category: 'chaussures', subcategory: '', eligible: true }, { country: '*', category: 'sacs', subcategory: '', eligible: true },
      { country: 'FR', category: 'sacs', subcategory: 'sacs-a-main', eligible: false }],
    attributeRules: [{ country: 'FR', category: 'chaussures', attribute: 'Type de chaussure', value: 'Baskets', eligible: false, priority: 0 },
      { country: 'FR', category: 'chaussures', attribute: 'Fait à la main', value: 'Oui', eligible: true, priority: 10 },
      { country: 'FR', category: 'sacs', attribute: 'Fait à la main', value: 'Oui', eligible: true, priority: 10 }] });
  const labels = { ...LABELS, categories: { ...LABELS.categories, chaussures: 'Chaussures', sacs: 'Sacs & Maroquinerie' }, subcategories: { ...LABELS.subcategories, 'sacs-a-main': 'Sacs à main' } };
  const fr = shippableCategories(withRules.categories, 'FR', labels, withRules.attributeRules);
  assert.ok(fr.eligible.includes('Chaussures (sauf Baskets non faits à la main)'), fr.eligible.join(' | '));
  assert.ok(fr.eligible.some((e) => e.startsWith('Sacs & Maroquinerie (sauf Sacs à main non faits à la main)')), fr.eligible.join(' | '));
  const ca = shippableCategories(withRules.categories, 'CA', labels, withRules.attributeRules);
  assert.ok(ca.eligible.includes('Chaussures') && ca.eligible.includes('Sacs & Maroquinerie'), 'Canada inchangé');
});

// ─── Retrait annoncé à l'arrivée (France) et envoi par la Poste (règles du 10 déc. 2026) ───

const FR_CITIES = ['Paris', 'Metz', 'Strasbourg', 'Lyon', 'Grenoble', 'Tours'];
const RAW_V9 = {
  ...RAW,
  countries: [
    {
      code: 'FR', name: 'France', currency: 'EUR', minDays: 3, maxDays: 7,
      // Un point resté en base pour Paris : jamais publié pour une ville à retrait annoncé.
      cities: FR_CITIES.map((name, i) => ({ id: `fr${i}`, name, fromXof: 9184, fromDisplay: 14, minDays: 3, maxDays: 7, pickupOnArrival: true, pickupPoints: name === 'Paris' ? [{ id: 'old', name: 'Ancien point', address: '9 rue Ancienne' }] : [] })),
    },
    { code: 'MA', name: 'Maroc', currency: 'MAD', cities: [{ id: 'ma1', name: 'Casablanca', fromXof: 12000, fromDisplay: 180, pickupPoints: [{ id: 'pm', name: 'Point Casablanca', address: '5 bd Y' }] }] },
    RAW.countries[1],
  ],
};
const POST_RAW = [{ countryCode: 'FR', cityId: 'fr0', cityName: 'Paris', currency: 'EUR', rates: [{ maxG: 250, price: 5.49 }], note: 'Tarif Colissimo' }];
const infoV9 = { ...parsePublicInternationalInfo(RAW_V9), postForwarding: parsePostForwardingCities(POST_RAW) };
const mainV9 = buildInternationalContent(infoV9, LABELS);
const frV9 = buildCountryContent(infoV9, 'FR', LABELS);
const maV9 = buildCountryContent(infoV9, 'MA', LABELS);
const caV9 = buildCountryContent(infoV9, 'CA', LABELS);

test('envoi par la Poste : seuls le pays et la ville de départ sont gardés, jamais la grille', () => {
  assert.deepEqual(parsePostForwardingCities(POST_RAW), [{ countryCode: 'FR', cityName: 'Paris' }]);
  for (const raw of [null, {}, 'x', [{ countryCode: 'FR' }], [{ cityName: 'Paris' }]]) assert.deepEqual(parsePostForwardingCities(raw), []);
  const all = [everyText(mainV9), everyText(frV9), htmlOf(frV9), htmlOf(mainV9), JSON.stringify(internationalJsonLd(frV9, 'https://ezial.net'))].join('\n');
  assert.ok(!/Colissimo|5,49|5\.49/.test(all), 'aucun tarif de la Poste publié');
});

test('France : villes à retrait annoncé, adresse envoyée par e-mail, aucun point publié', () => {
  assert.equal(frV9.country.pickupMode, 'arrival');
  assert.deepEqual(frV9.country.cities.map((c) => [c.name, c.pickupLabel, c.points.length]), FR_CITIES.map((n) => [n, ARRIVAL_LABEL, 0]));
  assert.equal(ARRIVAL_LABEL, 'adresse envoyée par e-mail à l’arrivée');
  const all = [everyText(frV9), htmlOf(frV9), JSON.stringify(internationalJsonLd(frV9, 'https://ezial.net'))].join('\n');
  assert.ok(!all.includes('Ancien point') && !all.includes('9 rue Ancienne'), 'point resté en base jamais publié');
  assert.ok(!/point de retrait partenaire/.test(everyText({ ...frV9, otherCountries: [] })), 'aucune promesse de point de retrait en France');
  const faq = Object.fromEntries(frV9.faq.map((f) => [f.q, f.a]));
  const recup = faq['Comment récupérer ma commande Ezial en France ?'];
  assert.ok(recup.startsWith('En France, une commande Ezial se récupère dans la ville choisie (Paris, Metz, Strasbourg, Lyon, Grenoble et Tours)'), recup);
  assert.match(recup, /adresse et le numéro de téléphone de récupération sont envoyés par e-mail dès que le colis est arrivé/);
  assert.ok(faq['Comment recevoir des produits sénégalais à Paris ?'].includes('envoyés par e-mail dès que le colis est arrivé à Paris'));
  assert.ok(frV9.summary.some((s) => s.startsWith('En France, une commande Ezial se récupère dans la ville choisie')));
  assert.ok(frV9.description.includes('Paris, Metz, Strasbourg, Lyon, Grenoble et Tours') && !frV9.description.includes('point de retrait'), frV9.description);
});

test('France : livraison à domicile par la Poste et « Autre ville de France », frais non facturés par Ezial', () => {
  assert.deepEqual(frV9.country.postForwarding, { fromCity: 'Paris', optionLabel: 'Autre ville de France' });
  const faq = Object.fromEntries(frV9.faq.map((f) => [f.q, f.a]));
  const home = faq['Puis-je me faire livrer à domicile en France ?'];
  assert.ok(home.startsWith('Oui, la livraison à domicile est possible en France'), home);
  assert.match(home, /arrivé à Paris, la personne qui vous le remet peut l’envoyer par la Poste/);
  assert.match(home, /ne sont pas facturés par Ezial/);
  const other = faq['J’habite dans une autre ville de France : puis-je commander ?'];
  assert.ok(other.startsWith('Oui, si vous habitez une autre ville de France que Paris, Metz, Strasbourg, Lyon, Grenoble ou Tours'), other);
  assert.match(other, /« Autre ville de France »/);
  assert.match(other, /arrive de Dakar à Paris, puis part par la Poste jusqu’à chez vous/);
  assert.equal(faq['Ezial livre-t-il à domicile en France ?'], undefined, 'plus de « non » à la livraison à domicile en France');
  assert.ok(!/ne livre pas à domicile en France/.test(everyText({ ...frV9, otherCountries: [] })));
  assert.ok(frV9.pickup.text.includes('la personne qui le remet peut l’envoyer par la Poste'), frV9.pickup.text);
  assert.ok(htmlOf(frV9).includes(frV9.pickup.text) && !htmlOf(frV9).includes('Il n’y a pas de livraison à domicile'));
  assert.ok(frV9.steps[1].text.includes('« Autre ville de France »'), frV9.steps[1].text);
  // Les trois questions demandées sont aussi sur la page principale, balisées FAQPage et identiques au HTML.
  const main = Object.fromEntries(mainV9.faq.map((f) => [f.q, f.a]));
  for (const q of ['Comment récupérer ma commande Ezial en France ?', 'Puis-je me faire livrer à domicile en France ?', 'J’habite dans une autre ville de France : puis-je commander ?']) {
    assert.ok(main[q] && faq[q], q);
    assert.ok(htmlOf(mainV9).includes(`<h3>${q}</h3><p>${main[q]}</p>`), q);
  }
  const [, faqLd] = internationalJsonLd(frV9, 'https://ezial.net');
  assert.equal(faqLd['@type'], 'FAQPage');
  assert.ok(faqLd.mainEntity.some((m) => m.name === 'J’habite dans une autre ville de France : puis-je commander ?'));
});

test('Maroc (Casablanca) et Canada : point de retrait inchangé, livraison à domicile organisée sur place', () => {
  assert.deepEqual(maV9.country.cities.map((c) => c.name), ['Casablanca']);
  assert.equal(maV9.country.pickupMode, 'points');
  assert.equal(maV9.country.postForwarding, null);
  assert.ok(maV9.faq.some((f) => f.q === 'Ezial livre-t-il à domicile au Maroc ?' && f.a.startsWith('Oui') && f.a.includes('à la charge de la cliente')));
  assert.ok(!maV9.faq.some((f) => /Autre ville|Puis-je me faire livrer/.test(f.q)));
  assert.deepEqual(maV9.country.cities[0].points.map((p) => [p.name, p.address]), [['Point Casablanca', '5 bd Y']]);
  assert.deepEqual(caV9.faq.map((f) => f.q), ca.faq.map((f) => f.q), 'Canada : mêmes questions qu’avant');
  assert.ok(mainV9.summary.includes('Au Maroc et au Canada, une livraison à domicile peut être organisée une fois le colis Ezial arrivé, à la charge de la cliente.'), mainV9.summary.join('\n'));
});

test('pages à retrait annoncé : titres et descriptions dans les limites, un seul H1, phrases GEO', () => {
  for (const c of [mainV9, frV9, maV9]) {
    assert.ok(c.title.length <= 60, `${c.title} (${c.title.length})`);
    assert.ok(c.description.length <= 160, `${c.description} (${c.description.length})`);
    assert.equal((htmlOf(c).match(/<h1>/g) ?? []).length, 1);
  }
  for (const s of [...frV9.summary, ...mainV9.summary]) assert.match(s, /Ezial|Dakar/, s);
  const fr = frV9.summary.join(' ');
  for (const w of ['Ezial', 'France', 'Paris', 'Sénégal', 'Dakar', 'la Poste']) assert.ok(fr.includes(w), w);
  // Données issues de la base : sans pickupOnArrival ni envoi par la Poste, les textes restent ceux des points de retrait.
  assert.equal(buildCountryContent(info, 'FR', LABELS).country.pickupMode, 'points');
});

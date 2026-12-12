// Livraison internationale Ezial (/livraison-internationale/ et une page par
// pays proposé) — textes des pages publiques, FAQ et données structurées.
// Source unique pour la page React (src/pages/InternationalPage.tsx) et sa
// version statique (scripts/seo/international.mjs), pour que les deux disent
// toujours la même chose. JavaScript pur (importable par Node) ; types dans
// internationalSeo.d.ts.
//
// Rédigé pour les moteurs de recherche (SEO), de réponse (AEO : questions
// réelles, réponse directe dans la première phrase, FAQPage) et génératifs
// (GEO : phrases autonomes qui nomment Ezial, Dakar, Sénégal, les pays, les
// villes, FCFA et la devise de destination).
//
// Rien n'est inventé : pays, villes, prix « à partir de », délais, points de
// retrait (nom, adresse, horaires, itinéraire) et catégories expédiables
// viennent uniquement des données publiques de la base (fonction
// international_public_info), qui ne contient QUE les destinations réellement
// proposées (offre active, ville complète, point actif avec adresse). Un pays
// inactif ou incomplet n'a donc ni page, ni lien, ni promesse. Jamais de tarif
// au kilo, de coût interne ni de note interne ; le téléphone et le WhatsApp des
// points sont donnés au client dans sa commande, pas sur les pages publiques.
// Villes « retrait annoncé à l'arrivée » (pickupOnArrival, France depuis le
// 10 déc. 2026, international-9-retrait-annonce.sql) : aucun point affiché,
// l'adresse et le numéro de récupération sont envoyés par e-mail à l'arrivée.
// Envoi par la Poste depuis une ville de départ (« Autre ville de France »,
// livraison à domicile) : annoncé seulement si la base le propose
// (intl_post_forwarding_info, passé dans info.postForwarding) ; jamais de tarif
// de la Poste sur les pages publiques (frais réglés avec la personne qui
// remet le colis, jamais facturés par Ezial).
// Les admins peuvent remplacer titre, description, H1, introduction et
// ajouter des questions (Ezial Admin › International › Pages SEO,
// table intl_seo_pages) : sans texte saisi, tout est généré ici.
import { formatFcfa } from './plans.js';
import { categoryHeading } from './seoText.js';
import {
  INTERNATIONAL_PATH, INTERNATIONAL_NAME, isInternationalPublished, countryWithArticle, countryIn, countrySlug, countryPath, cityAnchor, joinFr, pickRule,
} from './internationalLinks.js';

export {
  INTERNATIONAL_ROUTE, INTERNATIONAL_PATH, INTERNATIONAL_LEGACY_ROUTE, INTERNATIONAL_NAME, isInternationalPublished, countryWithArticle, countryIn,
  countrySlug, countryPath, findCountryBySlug, cityAnchor, joinFr, offeredCountries, countriesShippingCategory,
} from './internationalLinks.js';

/** Positionnement demandé par la personne, repris tel quel. */
// Produits expédiables : texte court affiché tel quel (page et version statique).
// Règle réelle (11 déc. 2026) : tout s'expédie ; vers la France, les copies de
// marques sont refusées ; les parfums ne profitent pas du demi-tarif ≤ 500 g.
export const INTERNATIONAL_PRODUCTS_TEXT = [
  'Tous les articles Ezial peuvent être expédiés depuis Dakar.',
  'Vers la France, les contrefaçons sont refusées : sacs et baskets de marque non faits à la main ne sont pas expédiés.',
  'Les parfums peuvent coûter plus cher à expédier.',
];

export const INTERNATIONAL_POSITIONING = 'Ezial, marketplace sénégalaise spécialisée dans la Mode, la Beauté, les Accessoires et la Parfumerie.';

/** Page affichée tant que l'offre (ou le pays) n'est pas ouverte (jamais indexée). */
export const INTERNATIONAL_SOON = {
  title: 'Livraison internationale Ezial, bientôt disponible',
  description: 'La commande depuis l’étranger sur Ezial, la marketplace sénégalaise de Dakar, n’est pas encore ouverte pour cette destination.',
  heading: 'Livraison internationale : bientôt disponible',
  text: 'La commande depuis l’étranger sur Ezial n’est pas encore ouverte pour cette destination. En attendant, vous pouvez découvrir les boutiques de Dakar sur Ezial.',
};

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;
const MIN_BILLED = 'avec un minimum de 1 kg facturé, et moitié prix pour un colis de 500 g ou moins (hors parfums)';

// ─── Formats (identiques à src/lib/internationalCore.ts, vérifié par les tests) ───

/** Montant dans la devise d'affichage de la destination (EUR, CAD…), sans décimales inutiles. */
export function formatMoney(amount, currency) {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 }).format(amount);
}

export function formatDays(min, max) {
  if (min && max) return min === max ? `${min} jours` : `${min} à ${max} jours`;
  if (max) return `${max} jours maximum`;
  return null;
}

// ─── Lecture des données publiques (même résultat que fetchPublicInternationalInfo) ───

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const numOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const strOrNull = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Textes SEO saisis dans Ezial Admin pour une page (null si rien de valable). */
function parseSeoEntry(v) {
  if (!v || typeof v !== 'object') return null;
  const faq = arr(v.faq).map((f) => ({ q: strOrNull(f.q), a: strOrNull(f.a) })).filter((f) => f.q && f.a);
  const entry = { title: strOrNull(v.title), description: strOrNull(v.description), h1: strOrNull(v.h1), intro: strOrNull(v.intro), faq };
  return entry.title || entry.description || entry.h1 || entry.intro || faq.length > 0 ? entry : null;
}

/** Réponse brute de la fonction international_public_info → { enabled, countries, categories, seo }. */
export function parsePublicInternationalInfo(raw) {
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  if (v.enabled !== true) return { enabled: false, countries: [], categories: [], attributeRules: [], seo: {} };
  const seo = {};
  if (v.seo && typeof v.seo === 'object' && !Array.isArray(v.seo)) {
    for (const [key, entry] of Object.entries(v.seo)) {
      const parsed = parseSeoEntry(entry);
      if (parsed && (key === 'main' || /^[A-Z]{2}$/.test(key))) seo[key] = parsed;
    }
  }
  return {
    enabled: true,
    countries: arr(v.countries).map((c) => ({
      code: String(c.code), name: String(c.name), currency: String(c.currency ?? 'EUR'),
      minDays: numOrNull(c.minDays), maxDays: numOrNull(c.maxDays),
      cities: arr(c.cities).map((ci) => ({
        id: String(ci.id), name: String(ci.name), fromXof: num(ci.fromXof), fromDisplay: num(ci.fromDisplay),
        minDays: numOrNull(ci.minDays), maxDays: numOrNull(ci.maxDays), pickupOnArrival: ci.pickupOnArrival === true,
        pickupPoints: arr(ci.pickupPoints).map((p) => ({
          id: String(p.id), name: strOrNull(p.name), address: strOrNull(p.address), postalCode: strOrNull(p.postalCode), hours: strOrNull(p.hours),
          latitude: numOrNull(p.latitude), longitude: numOrNull(p.longitude), mapsUrl: strOrNull(p.mapsUrl),
        })),
      })),
    })),
    categories: arr(v.categories).map((r) => ({
      country: String(r.country ?? '*'), category: String(r.category), subcategory: String(r.subcategory ?? ''), eligible: r.eligible === true, note: strOrNull(r.note),
    })),
    attributeRules: arr(v.attributeRules).map((r) => ({
      country: String(r.country ?? '*'), category: String(r.category), attribute: String(r.attribute), value: String(r.value), eligible: r.eligible === true, priority: num(r.priority),
    })),
    seo,
  };
}

/**
 * Réponse brute de intl_post_forwarding_info → [{ countryCode, cityName }] :
 * pays où l'envoi par la Poste depuis une ville de départ est proposé. Seuls
 * le pays et la ville de départ sont gardés (jamais la grille de prix).
 */
export function parsePostForwardingCities(raw) {
  return arr(raw)
    .map((r) => ({ countryCode: String(r.countryCode ?? '').toUpperCase(), cityName: strOrNull(r.cityName) }))
    .filter((r) => /^[A-Z]{2}$/.test(r.countryCode) && r.cityName);
}

const CURRENCY_NAMES = {
  EUR: 'euros', CAD: 'dollars canadiens', USD: 'dollars américains', CHF: 'francs suisses', GBP: 'livres sterling', MAD: 'dirhams marocains',
};

function firstFitting(candidates, max) {
  return candidates.find((c) => c.length <= max) ?? candidates[candidates.length - 1];
}

function vers(article) {
  // « vers le Canada », « vers l’Italie », « vers les États-Unis ».
  return `vers ${article}`;
}

function pointsLabel(n) {
  return n === 1 ? '1 point de retrait' : `${n} points de retrait`;
}

/** Libellé d'une ville à retrait annoncé à l'arrivée (à la place des points de retrait). */
export const ARRIVAL_LABEL = 'adresse envoyée par e-mail à l’arrivée';

/** « de France », « du Canada », « des États-Unis », « d’Italie ». */
function countryOf(c) {
  const w = c.withArticle;
  if (w.startsWith('le ')) return `du ${w.slice(3)}`;
  if (w.startsWith('les ')) return `des ${w.slice(4)}`;
  if (w.startsWith('la ')) return `de ${w.slice(3)}`;
  if (w.startsWith('l’') || w.startsWith("l'")) return `d’${w.slice(2)}`;
  return `de ${w}`;
}

/** Libellé de l'option « Autre ville » du choix de la ville (même règle que IntlPickupSelector). */
function otherCityOption(c) {
  return c.code === 'FR' ? 'Autre ville de France' : `Autre ville (${c.name})`;
}

/**
 * Lien Google Maps d'un point : lien saisi dans l'Admin (https seulement),
 * sinon itinéraire vers les coordonnées GPS, sinon vers l'adresse ; null sinon.
 * Même règle que pickupDirectionsUrl (src/lib/internationalCore.ts).
 */
export function pointDirectionsUrl(p, cityName) {
  if (p.mapsUrl && /^https:\/\//i.test(p.mapsUrl)) return p.mapsUrl;
  if (typeof p.latitude === 'number' && typeof p.longitude === 'number') return `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`;
  if (!p.address) return null;
  const address = [p.address, p.postalCode, cityName].filter((x) => x && String(x).trim()).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}

function summarizePoint(p, cityName) {
  const address = p.address ? [p.address, p.postalCode].filter(Boolean).join(', ') : null;
  return {
    name: p.name ?? `Point de retrait de ${cityName}`, address, street: p.address ?? null, postalCode: p.postalCode ?? null, hours: p.hours ?? null,
    latitude: p.latitude ?? null, longitude: p.longitude ?? null, directionsUrl: pointDirectionsUrl(p, cityName),
  };
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Introduction saisie dans l'Admin : un paragraphe par bloc séparé d'une ligne vide. */
function paragraphs(text) {
  return String(text ?? '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// ─── Pays desservis ───

function summarizeCountry(c, postForwarding = []) {
  const cities = (c.cities ?? []).filter((ci) => ci && ci.name);
  const arrival = cities.filter((ci) => ci.pickupOnArrival === true);
  const pf = postForwarding.find((x) => x.countryCode === c.code && x.cityName);
  const priced = cities.filter((ci) => ci.fromDisplay > 0);
  const pricedXof = cities.filter((ci) => ci.fromXof > 0);
  const minDisplay = priced.length > 0 ? Math.min(...priced.map((ci) => ci.fromDisplay)) : null;
  const minXof = pricedXof.length > 0 ? Math.min(...pricedXof.map((ci) => ci.fromXof)) : null;
  const cityMins = cities.map((ci) => ci.minDays).filter((d) => d > 0);
  const cityMaxs = cities.map((ci) => ci.maxDays).filter((d) => d > 0);
  const minDays = cityMins.length > 0 ? Math.min(...cityMins) : c.minDays;
  const maxDays = cityMaxs.length > 0 ? Math.max(...cityMaxs) : c.maxDays;
  return {
    code: c.code,
    name: c.name,
    slug: countrySlug(c),
    path: countryPath(c),
    withArticle: countryWithArticle(c),
    inCountry: countryIn(c),
    currency: c.currency,
    currencyName: CURRENCY_NAMES[c.currency] ?? c.currency,
    minDisplay,
    minXof,
    fromLabel: minDisplay !== null ? formatMoney(minDisplay, c.currency) : null,
    fromXofLabel: minXof !== null ? formatFcfa(minXof) : null,
    delay: formatDays(minDays, maxDays),
    // 'arrival' : toutes les villes à retrait annoncé ; 'points' : aucune ; 'mixed' : les deux.
    pickupMode: arrival.length === 0 ? 'points' : arrival.length === cities.length ? 'arrival' : 'mixed',
    postForwarding: pf ? { fromCity: pf.cityName, optionLabel: otherCityOption(c) } : null,
    cities: cities.map((ci) => {
      // Retrait annoncé à l'arrivée : aucun point publié, même s'il en reste en base.
      const onArrival = ci.pickupOnArrival === true;
      const points = onArrival ? [] : (ci.pickupPoints ?? []);
      return {
        name: ci.name,
        anchor: cityAnchor(ci.name),
        fromDisplay: ci.fromDisplay > 0 ? ci.fromDisplay : null,
        fromLabel: ci.fromDisplay > 0 ? formatMoney(ci.fromDisplay, c.currency) : null,
        fromXofLabel: ci.fromXof > 0 ? formatFcfa(ci.fromXof) : null,
        delay: formatDays(ci.minDays, ci.maxDays),
        pickupOnArrival: onArrival,
        pickupCount: points.length,
        pickupLabel: onArrival ? ARRIVAL_LABEL : pointsLabel(points.length),
        points: points.map((p) => summarizePoint(p, ci.name)),
      };
    }),
  };
}

/** Pays réellement proposés (au moins une ville complète), résumés. */
export function publishedCountries(info) {
  const pf = Array.isArray(info?.postForwarding) ? info.postForwarding : [];
  return (info?.countries ?? []).filter((c) => (c.cities ?? []).length > 0).map((c) => summarizeCountry(c, pf));
}

// ─── Catégories expédiables ───

/**
 * Catégories expédiables vers un pays, selon les règles publiques, résolues
 * comme la base (ezial_private.intl_product_eligible_in) : règle du pays
 * avant la règle « tous pays » (*), sous-catégorie avant catégorie, et non
 * expédiable sans règle. Les exceptions par produit ne sont pas publiques :
 * l'éligibilité finale est vérifiée à la commande.
 * labels = { categories: { id: libellé }, subcategories: { id: libellé } }.
 * Renvoie aussi les identifiants des catégories expédiables (liens internes).
 */
export function shippableCategories(rules, countryCode, labels, attributeRules = []) {
  // Règles par caractéristique du pays (ex. France : « Type de chaussure » = Baskets exclues, sauf « Fait à la main »).
  const attrFor = (categoryId) => attributeRules.filter((r) => r.category === categoryId && (r.country === countryCode || r.country === '*'));
  const eligible = [];
  const excluded = [];
  const eligibleIds = [];
  for (const [categoryId, menuLabel] of Object.entries(labels.categories ?? {})) {
    const label = categoryHeading(categoryId, menuLabel);
    const base = pickRule(rules, countryCode, categoryId, '')?.eligible ?? false;
    const subIds = [...new Set(rules.filter((r) => r.category === categoryId && r.subcategory !== '' && (r.country === countryCode || r.country === '*')).map((r) => r.subcategory))];
    const exceptions = subIds
      .filter((subId) => (pickRule(rules, countryCode, categoryId, subId)?.eligible ?? base) !== base)
      .map((subId) => labels.subcategories?.[subId] ?? subId);
    const attrs = attrFor(categoryId);
    if (base) for (const r of attrs) if (!r.eligible && !exceptions.includes(r.value)) exceptions.push(r.value);
    // « Fait à la main » (Made in Sénégal) : exception prioritaire, précisée après la liste.
    const handmadeOk = attrs.some((r) => r.eligible && r.attribute === 'Fait à la main');
    if (handmadeOk && exceptions.length > 0) exceptions[exceptions.length - 1] = `${exceptions[exceptions.length - 1]} non faits à la main`;
    if (base) {
      eligible.push(exceptions.length > 0 ? `${label} (sauf ${joinFr(exceptions)})` : label);
      eligibleIds.push({ id: categoryId, label });
      if (exceptions.length > 0) excluded.push(`${joinFr(exceptions)} (${label})`);
    } else {
      if (exceptions.length > 0) eligible.push(`${joinFr(exceptions)} (${label})`);
      excluded.push(exceptions.length > 0 ? `${label} (sauf ${joinFr(exceptions)})` : label);
    }
  }
  return { eligible, excluded, eligibleIds };
}

function productGroups(info, countries, labels) {
  const rules = info?.categories ?? [];
  const targets = countries.length > 0 ? countries : [{ code: '*', withArticle: null }];
  const groups = [];
  for (const c of targets) {
    const { eligibleIds: _ids, ...result } = shippableCategories(rules, c.code, labels, info?.attributeRules ?? []);
    const key = JSON.stringify(result);
    const existing = groups.find((g) => g.key === key);
    if (existing) existing.countries.push(c.withArticle);
    else groups.push({ key, countries: c.withArticle ? [c.withArticle] : [], ...result });
  }
  return groups.map(({ key: _key, ...g }) => g);
}

function productLinesFor(groups) {
  const groupPrefix = (g) => (groups.length > 1 && g.countries.length > 0 ? `${vers(joinFr(g.countries))}, ` : '');
  return groups.flatMap((g) => {
    const lines = [];
    if (g.eligible.length > 0) lines.push(`${groupPrefix(g)}les articles des catégories ${joinFr(g.eligible)} peuvent être expédiés depuis Dakar avec la livraison internationale Ezial.`);
    else lines.push(`${groupPrefix(g)}aucune catégorie n’est expédiable à l’étranger pour le moment.`);
    if (g.excluded.length > 0) lines.push(`${groupPrefix(g)}les catégories ${joinFr(g.excluded)} ne sont pas expédiables.`);
    return lines.map(capitalize);
  });
}

const PRODUCTS_CHECK = 'L’éligibilité de chaque article est vérifiée au moment de la commande : un article non expédiable est signalé avant le paiement.';

// ─── Phrases communes ───

const PROCESS_SENTENCE = 'Ezial collecte les articles auprès des boutiques à Dakar, prépare un colis par commande et l’expédie par groupage.';
const PICKUP_DETAILS = 'Le téléphone et le WhatsApp du point de retrait sont indiqués dans votre commande, avec l’itinéraire, dès que le colis est disponible.';
const ARRIVAL_DETAILS = 'L’adresse et le numéro de téléphone de récupération ne sont pas affichés à l’avance : ils sont envoyés par e-mail dès que le colis est arrivé dans la ville choisie.';
const POST_FEES = 'les frais de la Poste se règlent directement avec la personne qui remet le colis et ne sont pas facturés par Ezial';

const allPoints = (countries) => countries.every((c) => c.pickupMode === 'points');
const anyPoints = (countries) => countries.some((c) => c.pickupMode !== 'arrival');
const withPost = (countries) => countries.filter((c) => c.postForwarding);

/** Où et comment se récupère une commande dans ce pays (selon les villes). */
function retrievalSentence(c) {
  const arrival = c.cities.filter((ci) => ci.pickupOnArrival).map((ci) => ci.name);
  const points = c.cities.filter((ci) => !ci.pickupOnArrival).map((ci) => ci.name);
  const In = capitalize(c.inCountry);
  if (arrival.length === 0) return `${In}, une commande Ezial se récupère dans un point de retrait partenaire de la ville choisie (${joinFr(points)}).`;
  if (points.length === 0) return `${In}, une commande Ezial se récupère dans la ville choisie (${joinFr(arrival)}) : l’adresse et le numéro de téléphone de récupération sont envoyés par e-mail dès que le colis est arrivé dans la ville.`;
  return `${In}, une commande Ezial se récupère dans un point de retrait partenaire à ${joinFr(points)} ; à ${joinFr(arrival)}, l’adresse et le numéro de téléphone de récupération sont envoyés par e-mail dès que le colis est arrivé dans la ville.`;
}

/** Livraison à domicile par la Poste depuis la ville de départ (seulement si la base la propose). */
function homeDeliverySentence(c) {
  return `${capitalize(c.inCountry)}, la livraison à domicile est possible : une fois le colis arrivé à ${c.postForwarding.fromCity}, la personne qui le remet peut l’envoyer par la Poste ; ${POST_FEES}.`;
}

/** Cliente d'une autre ville du pays : même commande, option « Autre ville ». */
function otherCitySentence(c) {
  return `Une cliente Ezial qui habite une autre ville ${countryOf(c)} commande de la même façon, avec l’option « ${c.postForwarding.optionLabel} » : le colis arrive à ${c.postForwarding.fromCity}, puis part par la Poste jusqu’à chez elle.`;
}

/** Phrases sur la livraison à domicile : proposée (Poste) ou non, pays par pays. */
function homeSentences(countries) {
  const none = countries.filter((c) => !c.postForwarding);
  return [
    ...withPost(countries).flatMap((c) => [homeDeliverySentence(c), otherCitySentence(c)]),
    ...(none.length > 0 ? [`${capitalize(joinFr(none.map((c) => c.inCountry)))}, une livraison à domicile peut être organisée une fois le colis Ezial arrivé, à la charge de la cliente.`] : []),
  ];
}

/** Détails de récupération donnés sur la page d'un pays (sous la liste des villes). */
function pickupText(c) {
  return [
    ...(c.pickupMode !== 'arrival' ? [PICKUP_DETAILS] : []),
    ...(c.pickupMode !== 'points' ? [ARRIVAL_DETAILS] : []),
    ...homeSentences([c]),
  ].join(' ');
}

/** Fin des réponses sur le délai : ce qui se passe à l'arrivée. */
function afterArrival(countries) {
  if (allPoints(countries)) return 'Votre commande est ensuite à récupérer au point de retrait choisi.';
  if (!anyPoints(countries)) return 'L’adresse et le numéro de téléphone de récupération vous sont ensuite envoyés par e-mail dès l’arrivée du colis dans votre ville.';
  return 'Votre commande est ensuite à récupérer au point de retrait choisi ou, selon la ville, à l’adresse envoyée par e-mail dès l’arrivée du colis.';
}

/** « choisissez votre ville … » dans les réponses « comment commander ». */
function chooseClause(countries) {
  if (allPoints(countries)) return 'choisissez votre ville et un point de retrait partenaire';
  if (!anyPoints(countries)) return 'choisissez votre ville';
  return 'choisissez votre ville (et, selon la ville, un point de retrait partenaire)';
}

/** Questions demandées pour les pays à retrait annoncé et à envoi par la Poste (France). */
function arrivalAndPostFaq(c) {
  const faq = [];
  if (c.pickupMode !== 'points') {
    faq.push({
      q: `Comment récupérer ma commande Ezial ${c.inCountry} ?`,
      a: `${retrievalSentence(c)} L’adresse et le numéro de récupération ne sont pas affichés à l’avance sur le site Ezial.`,
    });
  }
  if (c.postForwarding) {
    const from = c.postForwarding.fromCity;
    faq.push({
      q: `Puis-je me faire livrer à domicile ${c.inCountry} ?`,
      a: `Oui, la livraison à domicile est possible ${c.inCountry} : une fois votre colis Ezial arrivé à ${from}, la personne qui vous le remet peut l’envoyer par la Poste jusqu’à chez vous. Les frais de la Poste se règlent directement avec elle et ne sont pas facturés par Ezial.`,
    });
    faq.push({
      q: `J’habite dans une autre ville ${countryOf(c)} : puis-je commander ?`,
      a: `Oui, si vous habitez une autre ville ${countryOf(c)} que ${joinFr(c.cities.map((ci) => ci.name), 'ou')}, vous commandez sur Ezial de la même façon en choisissant l’option « ${c.postForwarding.optionLabel} » : le colis arrive de Dakar à ${from}, puis part par la Poste jusqu’à chez vous. Les frais de la Poste se règlent directement avec la personne qui remet le colis et ne sont pas facturés par Ezial.`,
    });
  }
  return faq;
}

function currencyPhraseFor(countries) {
  const names = [...new Set(countries.filter((c) => c.fromLabel).map((c) => c.currencyName))];
  if (names.length === 0) return '';
  return names.length > 1 ? `${joinFr(names.map((n) => `en ${n}`), 'ou')} selon le pays` : `en ${names[0]}`;
}

function paymentSentence(countries) {
  const phrase = currencyPhraseFor(countries);
  return `Le paiement d’une commande internationale Ezial se fait en ligne par Orange Money ; le montant est débité en francs CFA (FCFA), la monnaie du Sénégal${phrase ? `, et le prix de l’expédition est aussi indiqué ${phrase}` : ''}.`;
}

function priceSentence(c) {
  return `L’expédition d’une commande Ezial de Dakar ${vers(c.withArticle)} coûte à partir de ${c.fromLabel}${c.fromXofLabel ? ` (${c.fromXofLabel})` : ''}, selon le poids estimé de la commande, ${MIN_BILLED}.`;
}

function delaySentence(c) {
  return `Le délai indicatif d’acheminement entre Dakar et ${c.withArticle} est de ${c.delay}.`;
}

const STEPS = [
  { title: 'Choisissez vos articles', text: 'Parcourez les boutiques de Dakar sur Ezial, connectez-vous à votre compte et ajoutez vos articles au panier.' },
  { title: 'Choisissez votre ville et votre point de retrait', text: 'Au moment de la commande, indiquez la ville desservie et le point de retrait partenaire où vous récupérerez votre colis.' },
  { title: 'Payez en ligne', text: 'Le prix de l’expédition, calculé selon le poids, s’ajoute au prix des articles.' },
  { title: 'Ezial prépare votre colis à Dakar', text: 'Ezial collecte les articles auprès des boutiques, prépare un colis par commande et l’expédie par groupage.' },
  { title: 'Récupérez votre commande', text: 'Votre commande vous attend au point de retrait. Une livraison à domicile peut être organisée sur place, à vos frais.' },
];

/** Étapes adaptées aux villes à retrait annoncé et à l'envoi par la Poste ; STEPS sinon. */
function stepsFor(countries) {
  const posts = withPost(countries);
  if (allPoints(countries) && posts.length === 0) return STEPS;
  const otherCity = posts.map((c) => `si vous habitez une autre ville ${countryOf(c)}, choisissez « ${c.postForwarding.optionLabel} »`);
  const choose = {
    title: allPoints(countries) ? STEPS[1].title : 'Choisissez votre ville',
    text: `Au moment de la commande, indiquez la ville desservie où vous récupérerez votre colis${anyPoints(countries) ? (allPoints(countries) ? ' et le point de retrait partenaire' : ' et, selon la ville, le point de retrait partenaire') : ''}${otherCity.length > 0 ? ` ; ${otherCity.join(' ; ')}` : ''}.`,
  };
  const pickup = allPoints(countries)
    ? 'Votre commande vous attend au point de retrait choisi.'
    : !anyPoints(countries)
      ? 'Dès que votre colis est arrivé dans votre ville, l’adresse et le numéro de téléphone de récupération vous sont envoyés par e-mail.'
      : 'Votre commande vous attend au point de retrait choisi ou, selon la ville, à l’adresse envoyée par e-mail dès l’arrivée du colis.';
  const home = posts.length > 0
    ? posts.map((c) => `${capitalize(c.inCountry)}, la personne qui remet le colis à ${c.postForwarding.fromCity} peut aussi l’envoyer par la Poste jusqu’à chez vous (frais de la Poste réglés directement avec elle).`).join(' ')
    : 'Une livraison à domicile peut être organisée une fois le colis arrivé, à vos frais.';
  return [STEPS[0], choose, STEPS[2], STEPS[3], { title: STEPS[4].title, text: `${pickup} ${home}` }];
}

/** Avantages pour la diaspora : uniquement le fonctionnement réel du service. */
function advantagesFor(countries) {
  const currency = currencyPhraseFor(countries);
  return [
    { title: 'Les boutiques de Dakar, en ligne', text: 'Vous commandez directement les articles des boutiques sénégalaises présentes sur Ezial, sans avoir besoin d’un proche à Dakar pour faire les achats.' },
    { title: 'Un prix d’expédition connu avant de payer', text: `Le prix de l’expédition est calculé selon le poids estimé de la commande et affiché avant le paiement, en FCFA${currency ? ` et ${currency}` : ''}.` },
    { title: 'Un seul colis préparé par Ezial', text: 'Même avec des articles de plusieurs boutiques, Ezial les rassemble à Dakar et prépare un colis par commande.' },
    allPoints(countries) && withPost(countries).length === 0
      ? { title: 'Un retrait près de chez vous', text: 'Votre commande vous attend dans un point de retrait partenaire de votre ville, et vous suivez son acheminement depuis votre compte Ezial.' }
      : {
        title: 'Une récupération dans votre ville',
        text: `Votre commande est acheminée de Dakar jusqu’à votre ville${withPost(countries).length > 0 ? ` ; ${joinFr(withPost(countries).map((c) => c.inCountry))}, elle peut aussi partir par la Poste jusqu’à chez vous` : ''}, et vous suivez son acheminement depuis votre compte Ezial.`,
      },
  ];
}

/** Applique les textes saisis dans l'Admin (titre, description, H1, introduction, questions ajoutées). */
function withOverrides(content, seo) {
  if (!seo) return content;
  return {
    ...content,
    title: seo.title ?? content.title,
    description: seo.description ?? content.description,
    h1: seo.h1 ?? content.h1,
    intro: seo.intro ? paragraphs(seo.intro) : content.intro,
    faq: [...content.faq, ...seo.faq.filter((f) => !content.faq.some((g) => g.q === f.q))],
  };
}

// ─── Page principale ───

/**
 * Tous les textes de la page principale à partir des données publiques
 * (parsePublicInternationalInfo / fetchPublicInternationalInfo).
 */
export function buildInternationalContent(info, labels) {
  const countries = publishedCountries(info);
  const articles = countries.map((c) => c.withArticle);
  const fromAll = articles.length > 0 ? joinFr(articles, 'et') : 'l’étranger';
  const priced = countries.filter((c) => c.fromLabel);
  const withDelay = countries.filter((c) => c.delay);
  const allCities = countries.flatMap((c) => c.cities.map((ci) => ci.name));
  const pointsOnly = allPoints(countries);
  const toWhere = pointsOnly ? 'en point de retrait' : 'jusqu’à votre ville';

  const title = firstFitting([
    `Livraison internationale depuis le Sénégal ${vers(fromAll)} | Ezial`,
    'Livraison internationale depuis le Sénégal | Ezial',
  ], TITLE_MAX);

  const priceClause = priced.length > 0 ? `, dès ${joinFr(priced.map((c) => (priced.length > 1 ? `${c.fromLabel} ${vers(c.withArticle)}` : c.fromLabel)))}` : '';
  const description = firstFitting([
    `Acheter en ligne au Sénégal depuis ${fromAll} : Ezial expédie les commandes des boutiques de Dakar ${toWhere}${priceClause}.`,
    `Acheter en ligne au Sénégal depuis ${fromAll} : Ezial expédie les commandes des boutiques de Dakar ${toWhere}.`,
    `Acheter en ligne au Sénégal depuis l’étranger : Ezial expédie les commandes des boutiques de Dakar ${toWhere}.`,
  ], DESCRIPTION_MAX);

  const h1 = countries.length > 0 ? `Livraison internationale : acheter au Sénégal depuis ${fromAll}` : 'Livraison internationale : acheter au Sénégal depuis l’étranger';

  const intro = [
    INTERNATIONAL_POSITIONING,
    `Depuis ${fromAll}, vous pouvez commander en ligne sur Ezial les articles des boutiques de Dakar, au Sénégal, et récupérer votre commande ${pointsOnly ? 'dans un point de retrait partenaire de votre ville' : 'dans votre ville'}.`,
  ];

  const summary = [
    `La livraison internationale Ezial permet d’acheter en ligne sur Ezial, la marketplace de Dakar (Sénégal), depuis ${fromAll}.`,
    PROCESS_SENTENCE,
    ...countries.map(retrievalSentence),
    ...(countries.length > 0 ? homeSentences(countries) : ['Une livraison à domicile peut être organisée une fois le colis Ezial arrivé, à la charge de la cliente.']),
    ...priced.map(priceSentence),
    ...withDelay.map(delaySentence),
    paymentSentence(countries),
  ];

  const groups = productGroups(info, countries, labels);
  const productLines = productLinesFor(groups);
  const products = { groups, lines: productLines, check: PRODUCTS_CHECK };

  const faq = [];
  faq.push({
    q: 'Comment fonctionne la livraison internationale Ezial ?',
    a: `La livraison internationale Ezial permet de commander depuis ${fromAll} les articles des boutiques de Dakar : ajoutez vos articles au panier, ${chooseClause(countries)}, puis payez par Orange Money. ${PROCESS_SENTENCE}`,
  });
  for (const c of countries) {
    faq.push({
      q: `Est-il possible de commander sur Ezial depuis ${c.withArticle} ?`,
      a: `Oui, il est possible de commander sur Ezial depuis ${c.withArticle} : la commande est expédiée de Dakar ${c.pickupMode === 'points' ? 'vers un point de retrait partenaire à' : 'jusqu’à'} ${joinFr(c.cities.map((ci) => ci.name))}${c.fromLabel ? `, à partir de ${c.fromLabel}` : ''}.`,
    });
  }
  faq.push({
    q: 'Combien coûte l’expédition depuis Dakar ?',
    a: priced.length > 0
      ? `L’expédition coûte à partir de ${joinFr(priced.map((c) => `${c.fromLabel} ${vers(c.withArticle)}`))}. Le prix dépend du poids estimé de la commande, ${MIN_BILLED}, et il est calculé au moment de la commande.`
      : `Le prix de l’expédition dépend du poids estimé de la commande, ${MIN_BILLED}, et il est calculé au moment de la commande.`,
  });
  faq.push({
    q: 'Où récupérer ma commande ?',
    a: (countries.length > 0 && !pointsOnly) || withPost(countries).length > 0
      ? [...countries.map(retrievalSentence), ...homeSentences(countries)].join(' ')
      : `Votre commande se récupère dans le point de retrait partenaire que vous choisissez dans votre ville${allCities.length > 0 ? ` (villes desservies : ${joinFr(allCities)})` : ''}. Une livraison à domicile peut être organisée une fois le colis arrivé, à la charge de la cliente.`,
  });
  for (const c of countries) faq.push(...arrivalAndPostFaq(c));
  if (withDelay.length > 0) {
    faq.push({
      q: 'Quel est le délai pour recevoir ma commande ?',
      a: `Le délai indicatif d’acheminement depuis Dakar est de ${joinFr(withDelay.map((c) => `${c.delay} ${vers(c.withArticle)}`))}. ${afterArrival(withDelay)}`,
    });
  }
  faq.push({
    q: 'Comment payer une commande depuis l’étranger ?',
    a: `Une commande internationale Ezial se paie en ligne par Orange Money. Le montant est débité en francs CFA (FCFA), la monnaie du Sénégal${currencyPhraseFor(countries) ? ` ; le prix de l’expédition est aussi indiqué ${currencyPhraseFor(countries)}` : ''}.`,
  });
  faq.push({
    q: 'Quels produits peut-on commander sur Ezial depuis l’étranger ?',
    a: INTERNATIONAL_PRODUCTS_TEXT.join(' '),
  });

  return withOverrides({
    kind: 'main',
    path: INTERNATIONAL_PATH,
    title,
    description,
    eyebrow: INTERNATIONAL_NAME,
    h1,
    intro,
    summary,
    advantages: advantagesFor(countries),
    steps: stepsFor(countries),
    countries,
    products,
    faq,
    closing: `Commandez auprès des boutiques de Dakar depuis ${fromAll}`,
  }, info?.seo?.main ?? null);
}

// ─── Page d'un pays ───

/**
 * Textes de la page d'un pays proposé (/livraison-internationale/<pays>/), ou
 * null si ce pays n'est pas proposé (offre désactivée, pays inactif ou sans
 * ville complète) : aucune page, aucune promesse.
 */
export function buildCountryContent(info, countryCode, labels) {
  if (!isInternationalPublished(info)) return null;
  const c = publishedCountries(info).find((x) => x.code === String(countryCode ?? '').toUpperCase());
  if (!c) return null;
  const cityNames = c.cities.map((ci) => ci.name);
  const citiesText = joinFr(cityNames);
  const { eligible, excluded, eligibleIds } = shippableCategories(info.categories ?? [], c.code, labels, info.attributeRules ?? []);
  const productLines = productLinesFor([{ countries: [], eligible, excluded }]);
  const currency = currencyPhraseFor([c]);
  const pointsOnly = c.pickupMode === 'points';
  const toCities = pointsOnly ? `en point de retrait à ${citiesText}` : `à ${citiesText}`;
  const toWhere = pointsOnly ? 'en point de retrait' : 'jusqu’à votre ville';

  const title = firstFitting([
    `Produits sénégalais expédiés ${c.inCountry} depuis Dakar | Ezial`,
    `Produits sénégalais expédiés ${c.inCountry} | Ezial`,
    `Livraison ${vers(c.withArticle)} | Ezial`,
  ], TITLE_MAX);
  const description = firstFitting([
    `Commander des produits sénégalais depuis ${c.withArticle} : Ezial expédie les boutiques de Dakar ${toCities}${c.fromLabel ? `, dès ${c.fromLabel}` : ''}.`,
    `Commander des produits sénégalais depuis ${c.withArticle} : Ezial expédie les boutiques de Dakar ${toWhere}${c.fromLabel ? `, dès ${c.fromLabel}` : ''}.`,
    `Commander des produits sénégalais depuis ${c.withArticle} : Ezial expédie les boutiques de Dakar ${toWhere}.`,
  ], DESCRIPTION_MAX);
  const h1 = `Commander des produits sénégalais depuis ${c.withArticle}`;

  const intro = [
    INTERNATIONAL_POSITIONING,
    `Depuis ${c.withArticle}, vous pouvez commander en ligne sur Ezial les articles des boutiques de Dakar, au Sénégal, et les récupérer ${pointsOnly ? `dans un point de retrait partenaire à ${citiesText}` : `à ${citiesText}`}.`,
  ];

  const summary = [
    `Oui, il est possible de commander sur Ezial depuis ${c.withArticle} : la livraison internationale Ezial dessert ${citiesText}.`,
    PROCESS_SENTENCE,
    retrievalSentence(c),
    ...homeSentences([c]),
    ...(c.fromLabel ? [priceSentence(c)] : []),
    ...(c.delay ? [delaySentence(c)] : []),
    paymentSentence([c]),
  ];

  const faq = [];
  faq.push({
    q: `Est-il possible de commander sur Ezial depuis ${c.withArticle} ?`,
    a: `Oui, il est possible de commander sur Ezial depuis ${c.withArticle} : ajoutez vos articles au panier, ${chooseClause([c]).replace('choisissez votre ville', `choisissez votre ville (${citiesText})`)}, puis payez par Orange Money. ${PROCESS_SENTENCE} ${retrievalSentence(c)}`,
  });
  faq.push({
    q: `Où acheter des produits sénégalais depuis ${c.withArticle} ?`,
    a: eligible.length > 0
      ? `Sur Ezial, la marketplace sénégalaise de Dakar, vous pouvez acheter depuis ${c.withArticle} les articles des catégories ${joinFr(eligible)} des boutiques de Dakar, expédiés ${toCities}.`
      : `Sur Ezial, la marketplace sénégalaise de Dakar ; aucune catégorie n’est toutefois expédiable ${vers(c.withArticle)} pour le moment.`,
  });
  faq.push({
    q: `Combien coûte une livraison du Sénégal ${vers(c.withArticle)} ?`,
    a: c.fromLabel
      ? `Une livraison du Sénégal ${vers(c.withArticle)} avec Ezial coûte à partir de ${c.fromLabel}${c.fromXofLabel ? ` (${c.fromXofLabel})` : ''} : ${joinFr(c.cities.filter((ci) => ci.fromLabel).map((ci) => `${ci.fromLabel} pour ${ci.name}`))}. Le prix dépend du poids estimé de la commande, ${MIN_BILLED}, et il est calculé avant le paiement.`
      : `Le prix d’une livraison du Sénégal ${vers(c.withArticle)} dépend du poids estimé de la commande, ${MIN_BILLED}, et il est calculé avant le paiement.`,
  });
  faq.push(...arrivalAndPostFaq(c));
  // Grandes villes : une question par ville (3 au plus), avec ses propres chiffres — jamais de page de ville vide.
  for (const ci of c.cities.slice(0, 3)) {
    const facts = [
      ci.fromLabel ? `l’expédition coûte à partir de ${ci.fromLabel}${ci.fromXofLabel ? ` (${ci.fromXofLabel})` : ''}` : null,
      ci.delay ? `le délai indicatif d’acheminement depuis Dakar est de ${ci.delay}` : null,
    ].filter(Boolean);
    if (ci.pickupOnArrival) {
      faq.push({
        q: `Comment recevoir des produits sénégalais à ${ci.name} ?`,
        a: `Pour recevoir des produits sénégalais à ${ci.name}, commandez sur Ezial et choisissez ${ci.name} au moment de la commande : l’adresse et le numéro de téléphone de récupération vous sont envoyés par e-mail dès que le colis est arrivé à ${ci.name}${facts.length > 0 ? ` ; ${joinFr(facts)}` : ''}.`,
      });
      continue;
    }
    const located = ci.points.filter((pt) => pt.address);
    const where = located.length === 1
      ? `le point de retrait ${located[0].name}, ${located[0].address}`
      : ci.pickupCount > 1 ? `l’un des ${ci.pickupCount} points de retrait partenaires de ${ci.name}` : `le point de retrait partenaire de ${ci.name}`;
    faq.push({
      q: `Comment recevoir des produits sénégalais à ${ci.name} ?`,
      a: `Pour recevoir des produits sénégalais à ${ci.name}, commandez sur Ezial et choisissez ${where} au moment de la commande${facts.length > 0 ? ` ; ${joinFr(facts)}` : ''}.`,
    });
  }
  if (c.delay) {
    faq.push({
      q: `Quel est le délai de livraison ${vers(c.withArticle)} ?`,
      a: `Le délai indicatif d’acheminement entre Dakar et ${c.withArticle} est de ${c.delay}. ${afterArrival([c])}`,
    });
  }
  // Sans envoi par la Poste proposé : livraison à domicile organisée sur place, à la charge de la cliente.
  if (!c.postForwarding) {
    faq.push({
      q: `Ezial livre-t-il à domicile ${c.inCountry} ?`,
      a: pointsOnly
        ? `Oui, une fois le colis arrivé ${c.inCountry}, une livraison à domicile peut être organisée, à la charge de la cliente ; sinon la commande se récupère dans un point de retrait partenaire à ${citiesText}. ${PICKUP_DETAILS}`
        : `Oui, une fois le colis arrivé ${c.inCountry}, une livraison à domicile peut être organisée, à la charge de la cliente. ${retrievalSentence(c)}`,
    });
  }
  faq.push({
    q: `Quels produits peut-on commander sur Ezial depuis ${c.withArticle} ?`,
    a: INTERNATIONAL_PRODUCTS_TEXT.filter((t) => c.code === 'FR' || !t.startsWith('Vers la France')).join(' '),
  });
  faq.push({
    q: `Comment payer une commande depuis ${c.withArticle} ?`,
    a: `Une commande Ezial passée depuis ${c.withArticle} se paie en ligne par Orange Money. Le montant est débité en francs CFA (FCFA), la monnaie du Sénégal${currency ? ` ; le prix de l’expédition est aussi indiqué ${currency}` : ''}.`,
  });

  return withOverrides({
    kind: 'country',
    code: c.code,
    path: c.path,
    title,
    description,
    eyebrow: `${INTERNATIONAL_NAME} · ${c.name}`,
    h1,
    intro,
    summary,
    advantages: advantagesFor([c]),
    steps: stepsFor([c]),
    country: c,
    countries: [c],
    otherCountries: publishedCountries(info).filter((x) => x.code !== c.code),
    categories: { eligible, excluded, links: eligibleIds },
    products: { groups: [{ countries: [c.withArticle], eligible, excluded }], lines: productLines, check: PRODUCTS_CHECK },
    pickup: { text: pickupText(c) },
    faq,
    closing: `Commandez auprès des boutiques de Dakar depuis ${c.withArticle}`,
  }, info.seo?.[c.code] ?? null);
}

// ─── Données structurées ───

export function internationalFaqJsonLd(content) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: content.faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  };
}

export function internationalServiceJsonLd(content, siteUrl) {
  const url = `${siteUrl}${content.path}`;
  const service = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: content.kind === 'country' ? `Livraison internationale Ezial ${vers(content.country.withArticle)}` : 'Livraison internationale Ezial',
    serviceType: allPoints(content.countries) && withPost(content.countries).length === 0
      ? 'Expédition internationale de commandes avec retrait en point partenaire'
      : 'Expédition internationale de commandes depuis Dakar (Sénégal)',
    description: content.description,
    url,
    provider: {
      '@type': 'Organization', name: 'Ezial', url: `${siteUrl}/`,
      address: { '@type': 'PostalAddress', addressLocality: 'Dakar', addressCountry: 'SN' },
    },
  };
  if (content.countries.length > 0) {
    service.areaServed = content.kind === 'country'
      ? content.country.cities.map((ci) => ({ '@type': 'City', name: ci.name, containedInPlace: { '@type': 'Country', name: content.country.name } }))
      : content.countries.map((c) => ({ '@type': 'Country', name: c.name }));
  }
  const offers = content.kind === 'country'
    ? content.country.cities.filter((ci) => ci.fromDisplay !== null).map((ci) => {
      const places = ci.points.filter((pt) => pt.street).map((pt) => ({
        '@type': 'Place', name: pt.name,
        address: { '@type': 'PostalAddress', streetAddress: pt.street, ...(pt.postalCode ? { postalCode: pt.postalCode } : {}), addressLocality: ci.name, addressCountry: content.country.code },
        ...(pt.latitude !== null && pt.longitude !== null ? { geo: { '@type': 'GeoCoordinates', latitude: pt.latitude, longitude: pt.longitude } } : {}),
        ...(pt.directionsUrl ? { hasMap: pt.directionsUrl } : {}),
      }));
      return {
        '@type': 'Offer',
        name: `Expédition de Dakar à ${ci.name}`,
        areaServed: { '@type': 'City', name: ci.name },
        priceSpecification: { '@type': 'PriceSpecification', minPrice: ci.fromDisplay, priceCurrency: content.country.currency },
        ...(places.length > 0 ? { availableAtOrFrom: places } : {}),
      };
    })
    : content.countries.filter((c) => c.minDisplay !== null).map((c) => ({
      '@type': 'Offer',
      name: `Expédition ${vers(c.withArticle)}`,
      areaServed: { '@type': 'Country', name: c.name },
      priceSpecification: { '@type': 'PriceSpecification', minPrice: c.minDisplay, priceCurrency: c.currency },
    }));
  if (offers.length > 0) service.offers = offers;
  return service;
}

/** Service + FAQPage, à placer dans le <head> de la page statique. */
export function internationalJsonLd(content, siteUrl) {
  return [internationalServiceJsonLd(content, siteUrl), internationalFaqJsonLd(content)];
}

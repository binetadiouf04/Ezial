// Ezial International (/international/) — textes de la page publique, FAQ et
// données structurées. Source unique pour la page React
// (src/pages/InternationalPage.tsx) et sa version statique
// (scripts/seo/international.mjs), pour que les deux disent toujours la même
// chose. JavaScript pur (importable par Node) ; types dans internationalSeo.d.ts.
//
// Rédigé pour les moteurs de recherche (SEO), de réponse (AEO : questions
// réelles, réponse directe dans la première phrase, FAQPage) et génératifs
// (GEO : phrases autonomes qui nomment Ezial, Dakar, Sénégal, les pays, FCFA
// et la devise de destination).
//
// Rien n'est inventé : pays, villes, prix « à partir de », délais et
// catégories expédiables viennent uniquement des données publiques de la base
// (fonction international_public_info). Jamais de tarif au kilo, de coût
// interne, ni de nom de partenaire (transporteur GP ou point de retrait) :
// seuls le nombre de points de retrait par ville est publié ici, leurs
// coordonnées étant données au moment de la commande.
import { formatFcfa } from './plans.js';
import { categoryHeading } from './seoText.js';

export const INTERNATIONAL_ROUTE = '/international';
export const INTERNATIONAL_PATH = '/international/';
export const INTERNATIONAL_NAME = 'Ezial International';

/** Positionnement demandé par la personne, repris tel quel. */
export const INTERNATIONAL_POSITIONING = 'Ezial, marketplace sénégalaise spécialisée dans la Mode, la Beauté, les Accessoires et la Parfumerie.';

/** Page affichée tant que l'offre n'est pas ouverte (jamais indexée). */
export const INTERNATIONAL_SOON = {
  title: 'Ezial International, bientôt disponible',
  description: 'Ezial International, la commande depuis l’étranger sur la marketplace sénégalaise Ezial, n’est pas encore ouverte.',
  heading: 'Ezial International arrive bientôt',
  text: 'La commande depuis l’étranger sur Ezial n’est pas encore ouverte. En attendant, vous pouvez découvrir les boutiques de Dakar sur Ezial.',
};

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;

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
const strOrNull = (v) => (typeof v === 'string' && v !== '' ? v : null);
const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** Réponse brute de la fonction international_public_info → { enabled, countries, categories }. */
export function parsePublicInternationalInfo(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  if (v.enabled !== true) return { enabled: false, countries: [], categories: [] };
  return {
    enabled: true,
    countries: arr(v.countries).map((c) => ({
      code: String(c.code), name: String(c.name), currency: String(c.currency ?? 'EUR'),
      minDays: numOrNull(c.minDays), maxDays: numOrNull(c.maxDays),
      cities: arr(c.cities).map((ci) => ({
        id: String(ci.id), name: String(ci.name), fromXof: num(ci.fromXof), fromDisplay: num(ci.fromDisplay),
        minDays: numOrNull(ci.minDays), maxDays: numOrNull(ci.maxDays),
        pickupPoints: arr(ci.pickupPoints).map((p) => ({ id: String(p.id) })),
      })),
    })),
    categories: arr(v.categories).map((r) => ({
      country: String(r.country ?? '*'), category: String(r.category), subcategory: String(r.subcategory ?? ''), eligible: r.eligible === true, note: strOrNull(r.note),
    })),
  };
}

/** La page n'existe (navigation, sitemap, prérendu) que si l'offre est activée en base. */
export function isInternationalPublished(info) {
  return Boolean(info && info.enabled === true);
}

// ─── Petits outils de rédaction ───

const COUNTRY_WITH_ARTICLE = {
  FR: 'la France', CA: 'le Canada', BE: 'la Belgique', CH: 'la Suisse', LU: 'le Luxembourg', DE: 'l’Allemagne', IT: 'l’Italie',
  ES: 'l’Espagne', PT: 'le Portugal', NL: 'les Pays-Bas', GB: 'le Royaume-Uni', US: 'les États-Unis', MA: 'le Maroc', CI: 'la Côte d’Ivoire',
};
const CURRENCY_NAMES = {
  EUR: 'euros', CAD: 'dollars canadiens', USD: 'dollars américains', CHF: 'francs suisses', GBP: 'livres sterling', MAD: 'dirhams marocains',
};

/** « la France », « le Canada »… (nom seul pour un pays sans article connu). */
export function countryWithArticle(country) {
  return COUNTRY_WITH_ARTICLE[String(country.code ?? '').toUpperCase()] ?? country.name;
}

/** « a », « a et b », « a, b et c ». */
export function joinFr(items, conjunction = 'et') {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`;
}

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

// ─── Pays desservis ───

function summarizeCountry(c) {
  const cities = (c.cities ?? []).filter((ci) => ci && ci.name);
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
    withArticle: countryWithArticle(c),
    currency: c.currency,
    currencyName: CURRENCY_NAMES[c.currency] ?? c.currency,
    minDisplay,
    minXof,
    fromLabel: minDisplay !== null ? formatMoney(minDisplay, c.currency) : null,
    fromXofLabel: minXof !== null ? formatFcfa(minXof) : null,
    delay: formatDays(minDays, maxDays),
    cities: cities.map((ci) => ({
      name: ci.name,
      fromLabel: ci.fromDisplay > 0 ? formatMoney(ci.fromDisplay, c.currency) : null,
      fromXofLabel: ci.fromXof > 0 ? formatFcfa(ci.fromXof) : null,
      delay: formatDays(ci.minDays, ci.maxDays),
      pickupCount: (ci.pickupPoints ?? []).length,
      pickupLabel: pointsLabel((ci.pickupPoints ?? []).length),
    })),
  };
}

// ─── Catégories expédiables ───

/**
 * Catégories expédiables vers un pays, selon les règles publiques, résolues
 * comme la base (ezial_private.intl_product_eligible_in) : règle du pays
 * avant la règle « tous pays » (*), sous-catégorie avant catégorie, et non
 * expédiable sans règle. Les exceptions par produit ne sont pas publiques :
 * l'éligibilité finale est vérifiée à la commande.
 * labels = { categories: { id: libellé }, subcategories: { id: libellé } }.
 */
export function shippableCategories(rules, countryCode, labels) {
  const pick = (category, subcategory) => {
    const scoped = rules.filter((r) => r.category === category && r.subcategory === subcategory);
    return scoped.find((r) => r.country === countryCode) ?? scoped.find((r) => r.country === '*') ?? null;
  };
  const eligible = [];
  const excluded = [];
  for (const [categoryId, menuLabel] of Object.entries(labels.categories ?? {})) {
    const label = categoryHeading(categoryId, menuLabel);
    const base = pick(categoryId, '')?.eligible ?? false;
    const subIds = [...new Set(rules.filter((r) => r.category === categoryId && r.subcategory !== '' && (r.country === countryCode || r.country === '*')).map((r) => r.subcategory))];
    const exceptions = subIds
      .filter((subId) => (pick(categoryId, subId)?.eligible ?? base) !== base)
      .map((subId) => labels.subcategories?.[subId] ?? subId);
    if (base) {
      eligible.push(exceptions.length > 0 ? `${label} (sauf ${joinFr(exceptions)})` : label);
      if (exceptions.length > 0) excluded.push(`${joinFr(exceptions)} (${label})`);
    } else {
      if (exceptions.length > 0) eligible.push(`${joinFr(exceptions)} (${label})`);
      excluded.push(exceptions.length > 0 ? `${label} (sauf ${joinFr(exceptions)})` : label);
    }
  }
  return { eligible, excluded };
}

function productGroups(info, countries, labels) {
  const rules = info?.categories ?? [];
  const targets = countries.length > 0 ? countries : [{ code: '*', withArticle: null }];
  const groups = [];
  for (const c of targets) {
    const result = shippableCategories(rules, c.code, labels);
    const key = JSON.stringify(result);
    const existing = groups.find((g) => g.key === key);
    if (existing) existing.countries.push(c.withArticle);
    else groups.push({ key, countries: c.withArticle ? [c.withArticle] : [], ...result });
  }
  return groups.map(({ key: _key, ...g }) => g);
}

// ─── Contenu de la page ───

/**
 * Tous les textes de la page à partir des données publiques
 * (parsePublicInternationalInfo / fetchPublicInternationalInfo).
 */
export function buildInternationalContent(info, labels) {
  const countries = (info?.countries ?? []).filter((c) => (c.cities ?? []).length > 0).map(summarizeCountry);
  const articles = countries.map((c) => c.withArticle);
  const fromAll = articles.length > 0 ? joinFr(articles, 'et') : 'l’étranger';
  const fromAny = articles.length > 0 ? joinFr(articles, 'ou') : 'l’étranger';
  const priced = countries.filter((c) => c.fromLabel);
  const withDelay = countries.filter((c) => c.delay);
  const currencyNames = [...new Set(priced.map((c) => c.currencyName))];
  const currencyPhrase = currencyNames.length > 1
    ? `${joinFr(currencyNames.map((n) => `en ${n}`), 'ou')} selon le pays`
    : currencyNames.map((n) => `en ${n}`).join('');
  const allCities = countries.flatMap((c) => c.cities.map((ci) => ci.name));

  const title = firstFitting([
    `Acheter en ligne à Dakar depuis ${fromAll} | Ezial`,
    `Acheter en ligne à Dakar depuis ${fromAll}`,
    'Ezial International : acheter en ligne à Dakar',
  ], TITLE_MAX);

  const priceClause = priced.length > 0 ? `, dès ${joinFr(priced.map((c) => (priced.length > 1 ? `${c.fromLabel} ${vers(c.withArticle)}` : c.fromLabel)))}` : '';
  const description = firstFitting([
    `Acheter en ligne au Sénégal depuis ${fromAll} : Ezial expédie vos commandes des boutiques de Dakar en point de retrait${priceClause}.`,
    `Acheter en ligne au Sénégal depuis ${fromAll} : Ezial expédie vos commandes des boutiques de Dakar en point de retrait.`,
    'Acheter en ligne au Sénégal depuis l’étranger : Ezial expédie vos commandes des boutiques de Dakar en point de retrait.',
  ], DESCRIPTION_MAX);

  const h1 = `Acheter sur Ezial depuis ${fromAll}`;

  const intro = [
    INTERNATIONAL_POSITIONING,
    `Depuis ${fromAll}, vous pouvez commander en ligne sur Ezial les articles des boutiques de Dakar, au Sénégal, et récupérer votre commande dans un point de retrait partenaire de votre ville.`,
  ];

  const priceSentence = (c) => `L’expédition d’une commande Ezial de Dakar ${vers(c.withArticle)} coûte à partir de ${c.fromLabel}${c.fromXofLabel ? ` (${c.fromXofLabel})` : ''}, selon le poids estimé de la commande, avec un minimum de 1 kg facturé.`;
  const delaySentence = (c) => `Le délai indicatif d’acheminement entre Dakar et ${c.withArticle} est de ${c.delay}.`;
  const paymentSentence = `Le paiement d’une commande Ezial International se fait en ligne par carte bancaire ; le montant est débité en francs CFA (FCFA), la monnaie du Sénégal${currencyNames.length > 0 ? `, et le prix de l’expédition est aussi indiqué ${currencyPhrase}` : ''}.`;
  const processSentence = 'Ezial collecte les articles auprès des boutiques à Dakar, prépare un colis par commande et l’expédie par groupage ; la commande se récupère dans un point de retrait partenaire de la ville choisie, sans livraison à domicile.';

  const summary = [
    `Ezial International permet d’acheter en ligne sur Ezial, la marketplace de Dakar (Sénégal), depuis ${fromAll}.`,
    processSentence,
    ...priced.map(priceSentence),
    ...withDelay.map(delaySentence),
    paymentSentence,
  ];

  const steps = [
    { title: 'Choisissez vos articles', text: 'Parcourez les boutiques de Dakar sur Ezial, connectez-vous à votre compte et ajoutez vos articles au panier.' },
    { title: 'Choisissez votre ville et votre point de retrait', text: 'Au moment de la commande, indiquez la ville desservie et le point de retrait partenaire où vous récupérerez votre colis.' },
    { title: 'Payez par carte bancaire', text: 'Le prix de l’expédition est calculé selon le poids estimé de la commande, avec un minimum de 1 kg facturé, et s’ajoute au prix des articles.' },
    { title: 'Ezial prépare votre colis à Dakar', text: 'Ezial collecte les articles auprès des boutiques, prépare un colis par commande et l’expédie par groupage.' },
    { title: 'Récupérez votre commande', text: 'Votre commande vous attend au point de retrait choisi : il n’y a pas de livraison à domicile.' },
  ];

  const groups = productGroups(info, countries, labels);
  const groupPrefix = (g) => (groups.length > 1 && g.countries.length > 0 ? `${vers(joinFr(g.countries))}, ` : '');
  const productLines = groups.flatMap((g) => {
    const lines = [];
    if (g.eligible.length > 0) lines.push(`${groupPrefix(g)}les articles des catégories ${joinFr(g.eligible)} peuvent être expédiés avec Ezial International.`);
    else lines.push(`${groupPrefix(g)}aucune catégorie n’est expédiable avec Ezial International pour le moment.`);
    if (g.excluded.length > 0) lines.push(`${groupPrefix(g)}les catégories ${joinFr(g.excluded)} ne sont pas expédiables.`);
    return lines.map((l) => l.charAt(0).toUpperCase() + l.slice(1));
  });
  const productsCheck = 'L’éligibilité de chaque article est vérifiée au moment de la commande : un article non expédiable est signalé avant le paiement.';
  const products = { groups, lines: productLines, check: productsCheck };

  const faq = [];
  faq.push({
    q: `Comment commander sur Ezial depuis ${fromAny} ?`,
    a: `Pour commander sur Ezial depuis ${fromAny}, ajoutez vos articles au panier, choisissez au moment de la commande votre ville et un point de retrait partenaire, puis payez par carte bancaire. ${processSentence}`,
  });
  faq.push({
    q: 'Combien coûte l’expédition depuis Dakar ?',
    a: priced.length > 0
      ? `L’expédition coûte à partir de ${joinFr(priced.map((c) => `${c.fromLabel} ${vers(c.withArticle)}`))}. Le prix dépend du poids estimé de la commande, avec un minimum de 1 kg facturé, et il est calculé au moment de la commande.`
      : 'Le prix de l’expédition dépend du poids estimé de la commande, avec un minimum de 1 kg facturé, et il est calculé au moment de la commande.',
  });
  faq.push({
    q: 'Où récupérer ma commande ?',
    a: `Votre commande se récupère dans le point de retrait partenaire que vous choisissez dans votre ville${allCities.length > 0 ? ` (villes desservies : ${joinFr(allCities)})` : ''}. Ezial International ne livre pas à domicile.`,
  });
  if (withDelay.length > 0) {
    faq.push({
      q: 'Quel est le délai pour recevoir ma commande ?',
      a: `Le délai indicatif d’acheminement depuis Dakar est de ${joinFr(withDelay.map((c) => `${c.delay} ${vers(c.withArticle)}`))}. Votre commande est ensuite à récupérer au point de retrait choisi.`,
    });
  }
  faq.push({
    q: 'Comment payer une commande depuis l’étranger ?',
    a: `Une commande Ezial International se paie en ligne par carte bancaire. Le montant est débité en francs CFA (FCFA), la monnaie du Sénégal${currencyNames.length > 0 ? ` ; le prix de l’expédition est aussi indiqué ${currencyPhrase}` : ''}.`,
  });
  faq.push({
    q: 'Quels produits peuvent être expédiés ?',
    a: `${productLines.join(' ')} ${productsCheck}`.trim(),
  });

  return {
    path: INTERNATIONAL_PATH,
    title,
    description,
    eyebrow: INTERNATIONAL_NAME,
    h1,
    intro,
    summary,
    steps,
    countries,
    products,
    faq,
    closing: `Commandez auprès des boutiques de Dakar depuis ${fromAll}`,
  };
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
  const url = `${siteUrl}${INTERNATIONAL_PATH}`;
  const service = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: INTERNATIONAL_NAME,
    serviceType: 'Expédition internationale de commandes avec retrait en point partenaire',
    description: content.description,
    url,
    provider: {
      '@type': 'Organization', name: 'Ezial', url: `${siteUrl}/`,
      address: { '@type': 'PostalAddress', addressLocality: 'Dakar', addressCountry: 'SN' },
    },
  };
  if (content.countries.length > 0) service.areaServed = content.countries.map((c) => ({ '@type': 'Country', name: c.name }));
  const offers = content.countries.filter((c) => c.minDisplay !== null).map((c) => ({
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

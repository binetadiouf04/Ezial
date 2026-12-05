// Livraison internationale — adresses des pages, noms de pays et règles
// publiques d'expédition par catégorie. Module LÉGER, importé par les liens
// internes du site (pied de page, accueil, fiches, catégories, boutiques) :
// il reste dans le bundle principal, contrairement aux textes complets des
// pages (internationalSeo.js, chargé avec la page). JavaScript pur ; types
// dans internationalLinks.d.ts.

export const INTERNATIONAL_ROUTE = '/livraison-internationale';
export const INTERNATIONAL_PATH = '/livraison-internationale/';
/** Ancienne adresse (avant le 4 déc. 2026) : redirigée en 301 vers INTERNATIONAL_PATH. */
export const INTERNATIONAL_LEGACY_ROUTE = '/international';
export const INTERNATIONAL_NAME = 'Livraison internationale';

// ─── Pays : article, préposition, adresse de la page ───

const COUNTRY_WITH_ARTICLE = {
  FR: 'la France', CA: 'le Canada', BE: 'la Belgique', CH: 'la Suisse', LU: 'le Luxembourg', DE: 'l’Allemagne', IT: 'l’Italie',
  ES: 'l’Espagne', PT: 'le Portugal', NL: 'les Pays-Bas', GB: 'le Royaume-Uni', US: 'les États-Unis', MA: 'le Maroc', CI: 'la Côte d’Ivoire',
};
// « en France », « au Canada », « aux États-Unis ».
const COUNTRY_IN = {
  FR: 'en France', CA: 'au Canada', BE: 'en Belgique', CH: 'en Suisse', LU: 'au Luxembourg', DE: 'en Allemagne', IT: 'en Italie',
  ES: 'en Espagne', PT: 'au Portugal', NL: 'aux Pays-Bas', GB: 'au Royaume-Uni', US: 'aux États-Unis', MA: 'au Maroc', CI: 'en Côte d’Ivoire',
};
const COUNTRY_SLUGS = { FR: 'france', CA: 'canada', US: 'etats-unis', MA: 'maroc', BE: 'belgique', CH: 'suisse', GB: 'royaume-uni', DE: 'allemagne', IT: 'italie', ES: 'espagne' };

/** « la France », « le Canada »… (nom seul pour un pays sans article connu). */
export function countryWithArticle(country) {
  return COUNTRY_WITH_ARTICLE[String(country.code ?? '').toUpperCase()] ?? country.name;
}

/** « en France », « au Canada »… (« à destination de <nom> » pour un pays sans préposition connue). */
export function countryIn(country) {
  return COUNTRY_IN[String(country.code ?? '').toUpperCase()] ?? `à destination de ${country.name}`;
}

/** Segment d'adresse d'un pays : « france », « etats-unis »… (nom sans accents pour un pays non listé). */
export function countrySlug(country) {
  const code = String(country.code ?? '').toUpperCase();
  if (COUNTRY_SLUGS[code]) return COUNTRY_SLUGS[code];
  const slug = String(country.name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || code.toLowerCase();
}

/** Adresse de la page d'un pays : /livraison-internationale/france/. */
export function countryPath(country) {
  return `${INTERNATIONAL_PATH}${countrySlug(country)}/`;
}

/** Pays proposé correspondant à un segment d'adresse (null si inconnu ou non proposé). */
export function findCountryBySlug(info, slug) {
  const wanted = String(slug ?? '').toLowerCase().replace(/\/+$/, '');
  return (info?.countries ?? []).find((c) => (c.cities ?? []).length > 0 && countrySlug(c) === wanted) ?? null;
}

/** Ancre d'une ville sur la page de son pays : « paris », « trois-rivieres ». */
export function cityAnchor(name) {
  return String(name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** « a », « a et b », « a, b et c ». */
export function joinFr(items, conjunction = 'et') {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`;
}

/** Les pages n'existent (navigation, sitemap, prérendu) que si l'offre est activée en base. */
export function isInternationalPublished(info) {
  return Boolean(info && info.enabled === true);
}

/** Pays réellement proposés (au moins une ville complète) : code, nom, article, préposition, adresse. */
export function offeredCountries(info) {
  if (!isInternationalPublished(info)) return [];
  return (info.countries ?? []).filter((c) => (c.cities ?? []).length > 0).map((c) => ({
    code: c.code, name: c.name, withArticle: countryWithArticle(c), inCountry: countryIn(c), slug: countrySlug(c), path: countryPath(c),
  }));
}

/** Règle publique applicable : règle du pays avant la règle « tous pays » (*). */
export function pickRule(rules, countryCode, category, subcategory) {
  const scoped = rules.filter((r) => r.category === category && r.subcategory === subcategory);
  return scoped.find((r) => r.country === countryCode) ?? scoped.find((r) => r.country === '*') ?? null;
}

/**
 * Pays proposés vers lesquels une catégorie (ou sous-catégorie) est
 * expédiable selon les règles publiques — pour les liens internes des pages
 * catégorie. Tableau vide si l'offre est désactivée.
 */
export function countriesShippingCategory(info, categoryId, subcategoryId = '') {
  const rules = info?.categories ?? [];
  return offeredCountries(info).filter((c) => {
    const sub = subcategoryId ? pickRule(rules, c.code, categoryId, subcategoryId) : null;
    return (sub ?? pickRule(rules, c.code, categoryId, ''))?.eligible === true;
  });
}

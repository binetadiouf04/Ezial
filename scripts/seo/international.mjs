// Static (crawlable) versions of the « Livraison internationale » pages:
// /livraison-internationale/ and one page per country actually offered
// (/livraison-internationale/<pays>/). Called by scripts/prerender-seo.mjs
// with the shared helpers (ctx).
//
// The pages exist only while the offer is enabled in the database
// (international_public_info → enabled: true), and a country page only while
// that country has at least one complete city (the function returns nothing
// else). Disabled, unreachable, slow or malformed: the pages are skipped with
// a message, never written, never listed in the sitemap — and the build never
// fails because of them. Any change to the configuration or to the SEO texts
// in Ezial Admin marks the catalog as changed, so the hourly rebuild
// regenerates these pages (docs/sql/international-5-seo.sql).
//
// All texts, titles, descriptions and FAQs come from
// src/shared/internationalSeo.js, the same module as the React page
// (src/pages/InternationalPage.tsx).
import {
  INTERNATIONAL_NAME, INTERNATIONAL_PATH, parsePublicInternationalInfo, parsePostForwardingCities, isInternationalPublished, buildInternationalContent,
  buildCountryContent, internationalJsonLd, publishedCountries,
} from '../../src/shared/internationalSeo.js';

const TIMEOUT_MS = 15000;

async function withTimeout(promise) {
  let timer;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`pas de réponse en ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS); });
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchInfo(supabase) {
  try {
    const { data, error } = await withTimeout(supabase.rpc('international_public_info'));
    if (error) return { error: error.message ?? String(error) };
    return { info: parsePublicInternationalInfo(data) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Countries offering the « Autre ville » post forwarding (intl_post_forwarding_info):
 * country + departure city only, never the rates. [] on any problem (the pages
 * then simply don't mention home delivery by post).
 */
async function fetchPostForwarding(supabase) {
  try {
    const { data, error } = await withTimeout(supabase.rpc('intl_post_forwarding_info'));
    return error ? [] : parsePostForwardingCities(data);
  } catch {
    return [];
  }
}

/** Shippable product ids (same function as the React page); [] on any problem. */
async function fetchProductIds(supabase, countryCode) {
  try {
    const { data, error } = await withTimeout(supabase.rpc('international_public_products', { p_country: countryCode, p_limit: 12 }));
    if (error || !Array.isArray(data)) return [];
    return data.map(String);
  } catch {
    return [];
  }
}

/** Renders the page body (plain HTML, one H1). Exported for the tests. */
export function internationalBodyHtml(content, { SITE_URL, esc, breadcrumbNav, breadcrumbItems, products = [] }) {
  const isCountry = content.kind === 'country';
  const where = isCountry ? `depuis ${content.country.withArticle}` : 'depuis l’étranger';
  const link = (path, text) => `<a href="${esc(`${SITE_URL}${path}`)}">${esc(text)}</a>`;
  const countriesHtml = content.countries.map((c) => `
        <section>
          <h3>${esc(isCountry ? `Livraison du Sénégal vers ${c.withArticle}` : c.name)}</h3>
          ${c.fromLabel ? `<p>Expédition ${esc(`vers ${c.withArticle}`)} à partir de ${esc(c.fromLabel)}${c.fromXofLabel ? ` (${esc(c.fromXofLabel)})` : ''}, selon le poids estimé de la commande, avec un minimum de 1 kg facturé.</p>` : ''}
          ${c.delay ? `<p>Délai indicatif d’acheminement depuis Dakar : ${esc(c.delay)}.</p>` : ''}
          <ul>${c.cities.map((ci) => `<li${isCountry ? ` id="${esc(ci.anchor)}"` : ''}>${esc(ci.name)} — ${esc([ci.fromLabel ? `à partir de ${ci.fromLabel}` : null, ci.delay, ci.pickupLabel].filter(Boolean).join(' · '))}${isCountry && ci.points.length > 0 ? `<ul>${ci.points.map((pt) => `<li>${esc(pt.name)}${pt.address ? ` — ${esc(pt.address)}` : ''}${pt.hours ? ` — ${esc(pt.hours)}` : ''}${pt.directionsUrl ? ` — <a href="${esc(pt.directionsUrl)}" rel="noopener noreferrer">Itinéraire</a>` : ''}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ul>
          ${isCountry ? `<p>${esc(content.pickup.text)}</p>` : `<p>${link(c.path, `Livraison ${c.inCountry} : tarifs, délais et FAQ`)}</p>`}
        </section>`).join('');
  const productsHtml = products.length > 0
    ? `<ul>${products.map((p) => `<li><a href="${esc(`${SITE_URL}${p.path}`)}">${esc(p.name)}</a> — ${esc(p.priceLabel)}</li>`).join('')}</ul>`
    : '<p>Parcourez les boutiques de Dakar : l’éligibilité de chaque article à l’expédition est indiquée avant le paiement.</p>';
  const otherLinks = isCountry
    ? `<nav aria-label="Autres destinations"><p>${link(INTERNATIONAL_PATH, 'Toutes les destinations de la livraison internationale')}${content.otherCountries.map((o) => ` · ${link(o.path, `Livraison ${o.inCountry}`)}`).join('')}</p></nav>`
    : '';
  return `
    ${breadcrumbNav(breadcrumbItems)}
    <main>
      <header>
        <p>${esc(content.eyebrow)}</p>
        <h1>${esc(content.h1)}</h1>
        ${content.intro.map((p) => `<p>${esc(p)}</p>`).join('')}
        <p><a href="#produits">Découvrir les produits expédiables</a></p>
      </header>
      <section>
        <h2>En bref</h2>
        ${content.summary.map((p) => `<p>${esc(p)}</p>`).join('')}
      </section>
      <section>
        <h2>${esc(`Pourquoi commander sur Ezial ${where} ?`)}</h2>
        <ul>${content.advantages.map((a) => `<li><h3>${esc(a.title)}</h3><p>${esc(a.text)}</p></li>`).join('')}</ul>
      </section>
      ${content.countries.length > 0 ? `<section>
        <h2>${esc(isCountry ? `Villes desservies ${content.country.inCountry}` : 'Pays et villes desservis')}</h2>${countriesHtml}
      </section>` : ''}
      <section>
        <h2>Quels produits peuvent être expédiés ?</h2>
        ${content.products.lines.map((p) => `<p>${esc(p)}</p>`).join('')}
        <p>${esc(content.products.check)}</p>
        ${isCountry && content.categories.links.length > 0 ? `<ul>${content.categories.links.map((c) => `<li>${link(`/categorie/${c.id}/`, c.label)}</li>`).join('')}</ul>` : ''}
      </section>
      <section id="produits">
        <h2>${esc(isCountry ? `Produits expédiables vers ${content.country.withArticle}` : 'Produits expédiables à l’étranger')}</h2>
        ${productsHtml}
        <p>${link('/boutiques/', 'Découvrir les boutiques de Dakar')}</p>
      </section>
      <section>
        <h2>${esc(`Comment commander ${where} ?`)}</h2>
        <ol>${content.steps.map((s) => `<li><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`).join('')}</ol>
      </section>
      <section>
        <h2>${esc(isCountry ? `Questions fréquentes : livraison ${content.country.inCountry}` : 'Questions fréquentes sur la livraison internationale')}</h2>
        ${content.faq.map(({ q, a }) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
        ${otherLinks}
      </section>
      <section>
        <h2>${esc(content.closing)}</h2>
        <p>${link('/boutiques/', 'Découvrir les boutiques de Dakar')}</p>
      </section>
    </main>`;
}

/** schema.org ItemList of the shippable products shown on the page (real URLs only). */
function itemListJsonLd(name, products) {
  return {
    '@context': 'https://schema.org', '@type': 'ItemList', name,
    itemListElement: products.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: p.url, name: p.name })),
  };
}

export async function buildInternationalPage(ctx) {
  const { supabase, SITE_URL, esc, renderPage, writeFile, breadcrumbNav, breadcrumbJsonLd, addSitemapUrl, CATEGORY_LABELS, SUBCATEGORY_LABELS, products: catalog, productPath, priceFor } = ctx;

  const { info: rawInfo, error } = await fetchInfo(supabase);
  if (error) {
    console.warn(`prerender-seo: pages Livraison internationale ignorées — données indisponibles (${error}).`);
    return;
  }
  if (!isInternationalPublished(rawInfo)) {
    console.log('prerender-seo: pages Livraison internationale ignorées — offre désactivée.');
    return;
  }
  const info = { ...rawInfo, postForwarding: await fetchPostForwarding(supabase) };

  const labels = { categories: CATEGORY_LABELS, subcategories: SUBCATEGORY_LABELS };
  const byId = new Map((catalog ?? []).map((p) => [p.id, p]));
  const productsFor = async (code) => (await fetchProductIds(supabase, code))
    .map((id) => byId.get(id)).filter(Boolean)
    .map((p) => ({ name: p.name, path: productPath(p), url: `${SITE_URL}${productPath(p)}`, priceLabel: `${priceFor(p).toLocaleString('fr-FR')} FCFA` }));

  const mainUrl = `${SITE_URL}${INTERNATIONAL_PATH}`;
  const pages = [{ content: buildInternationalContent(info, labels), code: null }];
  for (const c of publishedCountries(info)) {
    const content = buildCountryContent(info, c.code, labels);
    if (content) pages.push({ content, code: c.code });
  }

  let written = 0;
  for (const { content, code } of pages) {
    try {
      const canonical = `${SITE_URL}${content.path}`;
      const breadcrumbItems = [
        { name: 'Accueil', url: `${SITE_URL}/` },
        { name: INTERNATIONAL_NAME, url: mainUrl },
        ...(content.kind === 'country' ? [{ name: content.country.name, url: canonical }] : []),
      ];
      const products = await productsFor(code);
      writeFile(`${content.path}index.html`, renderPage({
        title: content.title,
        description: content.description,
        canonical,
        bodyHtml: internationalBodyHtml(content, { SITE_URL, esc, breadcrumbNav, breadcrumbItems, products }),
        jsonLd: [
          {
            '@context': 'https://schema.org', '@type': 'WebPage', name: content.title, url: canonical, description: content.description, inLanguage: 'fr',
            about: { '@type': 'Organization', name: 'Ezial', url: `${SITE_URL}/`, areaServed: { '@type': 'Country', name: 'Sénégal' } },
          },
          ...internationalJsonLd(content, SITE_URL),
          ...(products.length > 0 ? [itemListJsonLd(content.kind === 'country' ? `Produits expédiables vers ${content.country.withArticle}` : 'Produits expédiables à l’étranger', products)] : []),
          breadcrumbJsonLd(breadcrumbItems),
        ],
      }));
      addSitemapUrl({ loc: canonical });
      written += 1;
    } catch (e) {
      console.warn(`prerender-seo: page ${content.path} ignorée — ${e instanceof Error ? e.message : String(e)}.`);
    }
  }
  console.log(`prerender-seo: generated ${written} « Livraison internationale » page(s).`);
}

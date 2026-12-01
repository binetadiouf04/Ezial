// Static (crawlable) version of « Ezial International » (/international/).
// Called by scripts/prerender-seo.mjs with the shared helpers (ctx).
//
// The page exists only while the offer is enabled in the database
// (international_public_info → enabled: true). Disabled, unreachable,
// slow or malformed: the page is skipped with a message, never written,
// never listed in the sitemap — and the build never fails because of it.
//
// All texts, the title, the description and the FAQ come from
// src/shared/internationalSeo.js, the same module as the React page
// (src/pages/InternationalPage.tsx).
import {
  INTERNATIONAL_PATH, parsePublicInternationalInfo, isInternationalPublished, buildInternationalContent, internationalJsonLd,
} from '../../src/shared/internationalSeo.js';

const TIMEOUT_MS = 15000;

async function fetchInfo(supabase) {
  let timer;
  try {
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`pas de réponse en ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS); });
    const { data, error } = await Promise.race([supabase.rpc('international_public_info'), timeout]);
    if (error) return { error: error.message ?? String(error) };
    return { info: parsePublicInternationalInfo(data) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  } finally {
    clearTimeout(timer);
  }
}

/** Renders the page body (plain HTML, one H1). Exported for the tests. */
export function internationalBodyHtml(content, { SITE_URL, esc, breadcrumbNav, breadcrumbItems }) {
  const countriesHtml = content.countries.map((c) => `
        <section>
          <h3>${esc(c.name)}</h3>
          ${c.fromLabel ? `<p>Expédition ${esc(`vers ${c.withArticle}`)} à partir de ${esc(c.fromLabel)}${c.fromXofLabel ? ` (${esc(c.fromXofLabel)})` : ''}.</p>` : ''}
          ${c.delay ? `<p>Délai indicatif : ${esc(c.delay)}.</p>` : ''}
          <ul>${c.cities.map((ci) => `<li>${esc(ci.name)}${ci.fromLabel ? ` — à partir de ${esc(ci.fromLabel)}` : ''} — ${esc(ci.pickupLabel)}</li>`).join('')}</ul>
        </section>`).join('');
  return `
    ${breadcrumbNav(breadcrumbItems)}
    <main>
      <header>
        <p>${esc(content.eyebrow)}</p>
        <h1>${esc(content.h1)}</h1>
        ${content.intro.map((p) => `<p>${esc(p)}</p>`).join('')}
      </header>
      <section>
        <h2>En bref</h2>
        ${content.summary.map((p) => `<p>${esc(p)}</p>`).join('')}
      </section>
      <section>
        <h2>Comment ça marche ?</h2>
        <ol>${content.steps.map((s) => `<li><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`).join('')}</ol>
      </section>
      ${content.countries.length > 0 ? `<section>
        <h2>Pays et villes desservis</h2>${countriesHtml}
      </section>` : ''}
      <section>
        <h2>Quels produits peuvent être expédiés ?</h2>
        ${content.products.lines.map((p) => `<p>${esc(p)}</p>`).join('')}
        <p>${esc(content.products.check)}</p>
      </section>
      <section>
        <h2>Questions fréquentes sur Ezial International</h2>
        ${content.faq.map(({ q, a }) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
      </section>
      <section>
        <h2>${esc(content.closing)}</h2>
        <p><a href="${esc(`${SITE_URL}/boutiques/`)}">Découvrir les boutiques de Dakar</a></p>
      </section>
    </main>`;
}

export async function buildInternationalPage(ctx) {
  const { supabase, SITE_URL, esc, renderPage, writeFile, breadcrumbNav, breadcrumbJsonLd, addSitemapUrl, CATEGORY_LABELS, SUBCATEGORY_LABELS } = ctx;

  const { info, error } = await fetchInfo(supabase);
  if (error) {
    console.warn(`prerender-seo: page Ezial International ignorée — données indisponibles (${error}).`);
    return;
  }
  if (!isInternationalPublished(info)) {
    console.log('prerender-seo: page Ezial International ignorée — offre désactivée.');
    return;
  }

  try {
    const content = buildInternationalContent(info, { categories: CATEGORY_LABELS, subcategories: SUBCATEGORY_LABELS });
    const canonical = `${SITE_URL}${INTERNATIONAL_PATH}`;
    const breadcrumbItems = [{ name: 'Accueil', url: `${SITE_URL}/` }, { name: content.eyebrow, url: canonical }];
    writeFile(`${INTERNATIONAL_PATH}index.html`, renderPage({
      title: content.title,
      description: content.description,
      canonical,
      bodyHtml: internationalBodyHtml(content, { SITE_URL, esc, breadcrumbNav, breadcrumbItems }),
      jsonLd: [
        {
          '@context': 'https://schema.org', '@type': 'WebPage', name: content.title, url: canonical, description: content.description, inLanguage: 'fr',
          about: { '@type': 'Organization', name: 'Ezial', url: `${SITE_URL}/`, areaServed: { '@type': 'Country', name: 'Sénégal' } },
        },
        ...internationalJsonLd(content, SITE_URL),
        breadcrumbJsonLd(breadcrumbItems),
      ],
    }));
    addSitemapUrl({ loc: canonical });
    console.log('prerender-seo: generated the « Ezial International » page.');
  } catch (e) {
    console.warn(`prerender-seo: page Ezial International ignorée — ${e instanceof Error ? e.message : String(e)}.`);
  }
}

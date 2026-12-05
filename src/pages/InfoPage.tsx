import { useApp } from '@/store/AppContext';
import { useEffect, useMemo } from 'react';
import { applyHeadTags, useNoIndex, DEFAULT_OG_IMAGE, SITE_URL } from '@/lib/seoHead';
import { getInfoPage } from '@/shared/infoPages';
import InfoLayout from '@/components/info/InfoLayout';
import { usePublicInternationalInfo } from '@/lib/internationalPublic';
import { offeredCountries, joinFr, INTERNATIONAL_PATH } from '@/shared/internationalLinks';
import type { InfoPageDef } from '@/shared/infoPages';

// Institutional pages /info/<slug>. Texts and structure live in
// src/shared/infoPages.js (also read by the static SEO build,
// scripts/seo/info.mjs); the <head> tags are set here from the same
// definition (canonical on the main slug: /info/faq points to centre-aide).

// Livraison internationale : quand (et seulement quand) l'offre est activée en
// base avec au moins un pays proposé, une question est ajoutée à l'Aide & FAQ
// et une courte section à « Livraison & retrait ». Le contenu statique
// (src/shared/infoPages.js, version prérendue) ne promet rien.
function insertBefore(markdown: string, marker: string, addition: string): string {
  const at = markdown.indexOf(marker);
  return at === -1 ? `${markdown.trimEnd()}\n\n${addition}` : `${markdown.slice(0, at)}${addition}\n\n${markdown.slice(at)}`;
}

function withInternational(page: InfoPageDef, countries: string[]): InfoPageDef {
  if (countries.length === 0) return page;
  const list = joinFr(countries, 'et');
  if (page.slug === 'centre-aide') {
    const qa = `### Peut-on commander sur Ezial depuis l’étranger ?

Oui, depuis ${list} : la livraison internationale Ezial expédie vos articles depuis Dakar, au Sénégal, vers un point de retrait partenaire dans une ville desservie. Les villes desservies et les catégories expédiables sont présentées sur la page [Livraison internationale](${INTERNATIONAL_PATH}) ; l’éligibilité de chaque article est vérifiée à la commande.`;
    return { ...page, markdown: insertBefore(page.markdown, 'En savoir plus : [Livraison & retrait]', qa) };
  }
  if (page.slug === 'livraison') {
    const section = `## Livraison à l’étranger

Ezial expédie aussi depuis Dakar vers ${list}, avec un retrait dans un point partenaire d’une ville desservie. Les villes desservies et les catégories expédiables sont présentées sur la page [Livraison internationale](${INTERNATIONAL_PATH}).`;
    return { ...page, markdown: insertBefore(page.markdown, '## Un problème avec votre livraison ?', section) };
  }
  return page;
}

function sectionFromRoute(route: string): string | null {
  const query = route.split('?')[1];
  if (!query) return null;
  const value = new URLSearchParams(query).get('section');
  return value && /^[a-z0-9-]+$/.test(value) ? value : null;
}

export default function InfoPage({ slug }: { slug: string }) {
  const { navigate, route } = useApp();
  const basePage = getInfoPage(slug);
  const intlInfo = usePublicInternationalInfo();
  const page = useMemo(() => {
    if (!basePage || intlInfo?.enabled !== true) return basePage;
    if (basePage.slug !== 'centre-aide' && basePage.slug !== 'livraison') return basePage;
    return withInternational(basePage, offeredCountries(intlInfo).map((c) => c.withArticle));
  }, [basePage, intlInfo]);
  useNoIndex(!page);
  useEffect(() => {
    const title = page ? page.metaTitle : 'Page introuvable — Ezial';
    const description = page ? page.description : 'Cette page n’existe pas ou a été déplacée.';
    const canonical = page ? `${SITE_URL}/info/${page.slug}/` : `${SITE_URL}/`;
    applyHeadTags({ title, description, canonical, ogTitle: title, ogDescription: description, ogImage: DEFAULT_OG_IMAGE, ogType: 'website' });
  }, [page]);

  if (!page) {
    return (
      <div className="container-pro py-20 text-center">
        <h1 className="font-display text-3xl font-semibold text-ink">Page introuvable</h1>
        <p className="mt-3 text-ink/60">Cette page n’existe pas ou a été déplacée.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button onClick={() => navigate('/')} className="btn-primary">Retour à l’accueil</button>
          <button onClick={() => navigate('/info/centre-aide')} className="btn-outline">Aide & FAQ</button>
        </div>
      </div>
    );
  }

  return <InfoLayout key={page.slug} page={page} section={sectionFromRoute(route)} />;
}

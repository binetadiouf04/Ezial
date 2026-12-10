import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Globe2, Loader2, MapPin, Navigation } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { applyHeadTags, DEFAULT_OG_DESCRIPTION, DEFAULT_OG_IMAGE, DEFAULT_OG_TITLE, SITE_URL, useNoIndex } from '@/lib/seoHead';
import { usePublicInternationalInfo } from '@/lib/internationalPublic';
import { categories } from '@/data/categories';
import ProductGrid from '@/components/ProductGrid';
import {
  buildCountryContent, buildInternationalContent, findCountryBySlug, INTERNATIONAL_LEGACY_ROUTE, INTERNATIONAL_NAME, INTERNATIONAL_PATH,
  INTERNATIONAL_ROUTE, INTERNATIONAL_SOON, type AnyInternationalContent, type CategoryLabels,
} from '@/shared/internationalSeo';

// Livraison internationale (/livraison-internationale/ et une page par pays
// proposé, /livraison-internationale/<pays>/) : commander sur Ezial depuis
// l'étranger, avec retrait dans un point partenaire. Une page n'existe que si
// l'offre est activée en base ET, pour un pays, s'il a au moins une ville
// complète ; sinon une page « bientôt disponible », jamais indexée. Tous les
// textes viennent de src/shared/internationalSeo.js, partagé avec la version
// statique (scripts/seo/international.mjs, qui porte aussi les données
// structurées Service, FAQPage, ItemList et BreadcrumbList).

const LABELS: CategoryLabels = {
  categories: Object.fromEntries(categories.map((c) => [c.id, c.label])),
  subcategories: Object.fromEntries(categories.flatMap((c) => c.subcategories.map((s) => [s.id, s.label]))),
};

/** Lien réel (suivi par les moteurs, ouvrable dans un nouvel onglet) ; un clic simple navigue dans l'application. */
function AppLink({ route, className, children }: { route: string; className?: string; children: ReactNode }) {
  const { navigate } = useApp();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(route.replace(/\/+$/, '') || '/');
  };
  const href = route.endsWith('/') ? route : `${route}/`;
  return <a href={href} onClick={onClick} className={className}>{children}</a>;
}

// Bande bordeaux avec ondulations satinées et motif géométrique beige (identité visuelle), décorative.
function BrandBand({ patternId, children }: { patternId: string; children: ReactNode }) {
  return (
    <section className="relative isolate overflow-hidden bg-burgundy text-white">
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 h-full w-full">
        <defs>
          <pattern id={patternId} width="44" height="44" patternUnits="userSpaceOnUse">
            <path d="M22 0 44 22 22 44 0 22Z" fill="none" stroke="#D8C6C2" strokeWidth="0.75" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} opacity="0.07" />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 1440 400" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-3/4 w-full">
        <path d="M0 260C240 180 420 330 720 260S1200 150 1440 220V400H0Z" fill="#8C1024" opacity="0.35" />
        <path d="M0 320C300 250 520 380 820 320S1260 250 1440 300V400H0Z" fill="#ffffff" opacity="0.04" />
      </svg>
      {children}
    </section>
  );
}

const pillLight = 'inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-semibold text-burgundy transition-opacity hover:opacity-90 sm:w-auto';
const pillDark = 'inline-flex w-full items-center justify-center gap-2 rounded-full bg-burgundy px-7 py-3.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:w-auto';

function ShopsLink({ light = false }: { light?: boolean }) {
  return (
    <AppLink route="/boutiques/" className={light ? pillLight : pillDark}>
      Découvrir les boutiques de Dakar
      <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
    </AppLink>
  );
}

function ComingSoon() {
  useNoIndex(true);
  useEffect(() => {
    applyHeadTags({
      title: INTERNATIONAL_SOON.title, description: INTERNATIONAL_SOON.description, canonical: `${SITE_URL}/`,
      ogTitle: DEFAULT_OG_TITLE, ogDescription: DEFAULT_OG_DESCRIPTION, ogImage: DEFAULT_OG_IMAGE, ogType: 'website',
    });
  }, []);
  return (
    <div className="bg-cream text-ink">
      <div className="container-pro flex min-h-[50vh] flex-col items-center justify-center py-16 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-burgundy/[0.06] text-burgundy">
          <Globe2 size={24} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <h1 className="mt-5 font-display text-3xl font-semibold leading-tight text-ink sm:text-4xl">{INTERNATIONAL_SOON.heading}</h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink/70">{INTERNATIONAL_SOON.text}</p>
        <div className="mt-8"><ShopsLink /></div>
      </div>
    </div>
  );
}

/** Produits actuellement expédiables (vers ce pays, ou vers un pays proposé), d'après la base. */
function useShippableProducts(countryCode: string | null, active: boolean) {
  const { catalogProducts } = useApp();
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void import('@/lib/supabaseInternational')
      .then((m) => m.fetchInternationalProductIds(countryCode, 12))
      .then((list) => { if (!cancelled) setIds(list); });
    return () => { cancelled = true; };
  }, [countryCode, active]);
  return useMemo(() => {
    if (!ids) return [];
    const byId = new Map(catalogProducts.map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is NonNullable<typeof p> => Boolean(p));
  }, [ids, catalogProducts]);
}

/** Envoi par la Poste proposé (« Autre ville », livraison à domicile) : pays et ville de départ seulement, [] sinon. */
function usePostForwardingCities(active: boolean) {
  const [list, setList] = useState<{ countryCode: string; cityName: string }[]>([]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void import('@/lib/supabaseInternational')
      .then((m) => m.fetchPostForwardingInfo())
      .then((rows) => { if (!cancelled) setList(rows.map((r) => ({ countryCode: r.countryCode, cityName: r.cityName })).filter((r) => r.countryCode && r.cityName)); });
    return () => { cancelled = true; };
  }, [active]);
  return list;
}

function SectionTitle({ id, eyebrow, children }: { id: string; eyebrow?: string; children: ReactNode }) {
  return (
    <div className="max-w-2xl">
      {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
      <h2 id={id} className="section-title">{children}</h2>
    </div>
  );
}

export default function InternationalPage({ countrySlug }: { countrySlug?: string }) {
  const baseInfo = usePublicInternationalInfo();
  const postForwarding = usePostForwardingCities(Boolean(baseInfo?.enabled));
  const info = useMemo(() => (baseInfo ? { ...baseInfo, postForwarding } : null), [baseInfo, postForwarding]);
  const country = useMemo(() => (countrySlug && info?.enabled ? findCountryBySlug(info, countrySlug) : null), [info, countrySlug]);
  const content: AnyInternationalContent | null = useMemo(() => {
    if (!info?.enabled) return null;
    if (countrySlug) return country ? buildCountryContent(info, country.code, LABELS) : null;
    return buildInternationalContent(info, LABELS);
  }, [info, countrySlug, country]);
  const products = useShippableProducts(content?.kind === 'country' ? content.code : null, Boolean(content));

  // Ancienne adresse /international : l'adresse affichée devient la nouvelle (la version statique redirige en 301).
  useEffect(() => {
    if (window.location.pathname.replace(/\/+$/, '') === INTERNATIONAL_LEGACY_ROUTE) window.history.replaceState(window.history.state, '', INTERNATIONAL_PATH);
  }, []);

  useEffect(() => {
    if (!content) return;
    applyHeadTags({
      title: content.title, description: content.description, canonical: `${SITE_URL}${content.path}`,
      ogTitle: content.title, ogDescription: content.description, ogImage: DEFAULT_OG_IMAGE, ogType: 'website',
    });
  }, [content]);

  if (!info) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center" role="status" aria-label="Chargement">
        <Loader2 size={24} className="animate-spin text-ink/30" aria-hidden="true" />
      </div>
    );
  }
  if (!content) return <ComingSoon />;

  const isCountry = content.kind === 'country';
  const where = isCountry ? `depuis ${content.country.withArticle}` : 'depuis l’étranger';

  return (
    <div className="bg-cream text-ink">
      {/* Présentation */}
      <BrandBand patternId="international-hero-pattern">
        <div className="container-pro py-12 sm:py-20 lg:py-24">
          <nav aria-label="Fil d’Ariane" className="mb-6 text-xs text-white/60">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li><AppLink route="/" className="hover:text-white">Accueil</AppLink></li>
              <li aria-hidden="true"><ChevronRight size={12} /></li>
              {isCountry ? (
                <>
                  <li><AppLink route={INTERNATIONAL_PATH} className="hover:text-white">{INTERNATIONAL_NAME}</AppLink></li>
                  <li aria-hidden="true"><ChevronRight size={12} /></li>
                  <li className="text-white/85" aria-current="page">{content.country.name}</li>
                </>
              ) : <li className="text-white/85" aria-current="page">{INTERNATIONAL_NAME}</li>}
            </ol>
          </nav>
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-beige">{content.eyebrow}</p>
            <h1 className="mt-4 font-display text-4xl font-semibold leading-[1.1] tracking-tightish sm:text-5xl">{content.h1}</h1>
            <div className="mt-5 space-y-3 text-base leading-relaxed text-white/80 sm:text-lg">
              {content.intro.map((p) => <p key={p}>{p}</p>)}
            </div>
            <div className="mt-8">
              <a href="#produits" className={pillLight}>
                Découvrir les produits expédiables
                <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </BrandBand>

      {/* En bref : réponses directes, citables seules */}
      <section aria-labelledby="international-summary" className="border-b border-line bg-white">
        <div className="container-pro py-10 sm:py-12">
          <div className="max-w-3xl">
            <h2 id="international-summary" className="text-xs font-semibold uppercase tracking-[0.16em] text-burgundy">En bref</h2>
            <div className="mt-3 space-y-2 text-[15px] leading-relaxed text-ink/75">
              {content.summary.map((line) => <p key={line}>{line}</p>)}
            </div>
          </div>
        </div>
      </section>

      {/* Avantages pour la diaspora */}
      <section aria-labelledby="international-advantages" className="container-pro py-14 sm:py-20">
        <SectionTitle id="international-advantages" eyebrow="Diaspora sénégalaise">Pourquoi commander sur Ezial {where} ?</SectionTitle>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:gap-5">
          {content.advantages.map((a) => (
            <li key={a.title} className="rounded-2xl border border-line bg-white p-6">
              <h3 className="font-display text-xl font-semibold text-ink">{a.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/65">{a.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Villes desservies, tarifs, délais et points de retrait */}
      <section aria-labelledby="international-countries" className="border-y border-line bg-white">
        <div className="container-pro py-14 sm:py-20">
          <SectionTitle id="international-countries" eyebrow={content.countries.every((c) => c.pickupMode === 'points') ? 'Tarifs, délais et points de retrait' : 'Villes, tarifs et délais'}>
            {isCountry ? `Villes desservies ${content.country.inCountry}` : 'Pays et villes desservis'}
          </SectionTitle>
          <div className={`mt-8 grid gap-4 lg:gap-5 ${isCountry ? '' : 'md:grid-cols-2'}`}>
            {content.countries.map((c) => (
              <section key={c.code} aria-labelledby={`international-country-${c.code}`} className="rounded-2xl border border-line bg-cream/60 p-5 sm:p-6">
                <h3 id={`international-country-${c.code}`} className="font-display text-2xl font-semibold text-ink">
                  {isCountry ? `Livraison du Sénégal vers ${c.withArticle}` : c.name}
                </h3>
                {c.fromLabel ? (
                  <p className="mt-2 text-sm text-ink/75">
                    Expédition vers {c.withArticle} à partir de <strong className="font-semibold text-burgundy">{c.fromLabel}</strong>
                    {c.fromXofLabel ? ` (${c.fromXofLabel})` : ''}, selon le poids estimé de la commande, avec un minimum de 1 kg facturé (moitié prix jusqu’à 500 g, hors parfums), plus 500 FCFA de collecte à Dakar par boutique.
                  </p>
                ) : null}
                {c.delay ? <p className="mt-1 text-sm text-ink/60">Délai indicatif d’acheminement depuis Dakar : {c.delay}.</p> : null}
                <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-white">
                  {c.cities.map((ci) => (
                    <li key={ci.name} id={isCountry ? ci.anchor : undefined} className="flex scroll-mt-24 items-start gap-3 px-4 py-3">
                      <MapPin size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-ink">{ci.name}</p>
                        <p className="text-xs text-ink/60">
                          {[ci.fromLabel ? `À partir de ${ci.fromLabel}` : null, ci.delay, ci.pickupLabel].filter(Boolean).join(' · ')}
                        </p>
                        {isCountry && ci.points.length > 0 ? (
                          <ul className="mt-2 space-y-2">
                            {ci.points.map((pt) => (
                              <li key={`${pt.name}-${pt.address ?? ''}`} className="rounded-lg bg-cream/70 px-3 py-2 text-xs leading-relaxed text-ink/70">
                                <p className="font-medium text-ink">{pt.name}</p>
                                {pt.address ? <p>{pt.address}</p> : null}
                                {pt.hours ? <p>Horaires : {pt.hours}</p> : null}
                                {pt.directionsUrl ? (
                                  <a href={pt.directionsUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-[32px] items-center gap-1 font-semibold text-burgundy hover:underline">
                                    <Navigation size={13} strokeWidth={1.5} aria-hidden="true" /> Itinéraire
                                  </a>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
                {isCountry ? (
                  <p className="mt-4 text-xs leading-relaxed text-ink/60">{content.pickup.text}</p>
                ) : (
                  <p className="mt-4">
                    <AppLink route={c.path} className="inline-flex items-center gap-1 text-sm font-semibold text-burgundy hover:underline">
                      Livraison {c.inCountry} : tarifs, délais et FAQ
                      <ChevronRight size={14} aria-hidden="true" />
                    </AppLink>
                  </p>
                )}
              </section>
            ))}
          </div>
        </div>
      </section>

      {/* Catégories expédiables */}
      <section aria-labelledby="international-products-rules" className="container-pro py-14 sm:py-20">
        <SectionTitle id="international-products-rules">Quels produits peuvent être expédiés ?</SectionTitle>
        <div className="mt-4 max-w-3xl space-y-2 text-[15px] leading-relaxed text-ink/75">
          {content.products.lines.map((line) => <p key={line}>{line}</p>)}
          <p className="text-sm text-ink/60">{content.products.check}</p>
        </div>
        {isCountry && content.categories.links.length > 0 ? (
          <ul className="mt-6 flex flex-wrap gap-2">
            {content.categories.links.map((cat) => (
              <li key={cat.id}>
                <AppLink route={`/categorie/${cat.id}/`} className="inline-flex items-center rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:border-burgundy hover:text-burgundy">
                  {cat.label}
                </AppLink>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* Sélection dynamique : produits actuellement expédiables */}
      <section id="produits" aria-labelledby="international-selection" className="scroll-mt-24 border-y border-line bg-white">
        <div className="container-pro py-14 sm:py-20">
          <SectionTitle id="international-selection" eyebrow="Disponibles maintenant">
            {isCountry ? `Produits expédiables vers ${content.country.withArticle}` : 'Produits expédiables à l’étranger'}
          </SectionTitle>
          {products.length > 0 ? (
            <div className="mt-8"><ProductGrid products={products} columns={4} /></div>
          ) : (
            <p className="mt-4 max-w-2xl text-[15px] text-ink/65">Parcourez les boutiques de Dakar : l’éligibilité de chaque article à l’expédition est indiquée avant le paiement.</p>
          )}
          <div className="mt-8 flex justify-center"><ShopsLink /></div>
        </div>
      </section>

      {/* Comment commander ? */}
      <section aria-labelledby="international-steps" className="container-pro py-14 sm:py-20">
        <SectionTitle id="international-steps" eyebrow={`En ${content.steps.length} étapes`}>Comment commander {where} ?</SectionTitle>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {content.steps.map((step, i) => (
            <li key={step.title} className="rounded-2xl border border-line bg-white p-6">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-burgundy font-display text-lg font-semibold text-white" aria-hidden="true">{i + 1}</span>
              <h3 className="mt-4 font-display text-xl font-semibold text-ink">
                <span className="sr-only">Étape {i + 1} : </span>{step.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink/65">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Questions fréquentes (mêmes questions et réponses que les données FAQPage de la page statique) */}
      <section aria-labelledby="international-faq" className="border-t border-line bg-white">
        <div className="container-pro py-14 sm:py-20">
          <div className="mx-auto max-w-3xl">
            <h2 id="international-faq" className="section-title">
              {isCountry ? `Questions fréquentes : livraison ${content.country.inCountry}` : 'Questions fréquentes sur la livraison internationale'}
            </h2>
            <div className="mt-8 divide-y divide-line rounded-2xl border border-line bg-white">
              {content.faq.map(({ q, a }) => (
                <details key={q} className="group px-5 py-4 sm:px-6">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                    <h3 className="font-sans text-[15px] font-medium">{q}</h3>
                    <ChevronDown size={18} strokeWidth={1.5} className="flex-shrink-0 text-ink/40 transition-transform group-open:rotate-180" aria-hidden="true" />
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-ink/70">{a}</p>
                </details>
              ))}
            </div>
            {isCountry ? (
              <nav aria-label="Autres destinations" className="mt-8 text-sm text-ink/70">
                <p>
                  <AppLink route={INTERNATIONAL_ROUTE} className="font-semibold text-burgundy hover:underline">Toutes les destinations de la livraison internationale</AppLink>
                  {content.otherCountries.length > 0 ? ' · ' : ''}
                  {content.otherCountries.map((o, i) => (
                    <span key={o.code}>
                      {i > 0 ? ' · ' : ''}
                      <AppLink route={o.path} className="text-burgundy hover:underline">Livraison {o.inCountry}</AppLink>
                    </span>
                  ))}
                </p>
              </nav>
            ) : null}
          </div>
        </div>
      </section>

      {/* Appel final */}
      <BrandBand patternId="international-final-pattern">
        <div className="container-pro py-14 text-center sm:py-20">
          <h2 className="mx-auto max-w-xl font-display text-3xl font-semibold leading-tight tracking-tightish sm:text-4xl">
            {content.closing}
          </h2>
          <div className="mt-8"><ShopsLink light /></div>
        </div>
      </BrandBand>
    </div>
  );
}

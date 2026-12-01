import { useEffect, useMemo, type MouseEvent, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, Globe2, Loader2, MapPin } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { applyHeadTags, DEFAULT_OG_DESCRIPTION, DEFAULT_OG_IMAGE, DEFAULT_OG_TITLE, SITE_URL, useNoIndex } from '@/lib/seoHead';
import { usePublicInternationalInfo } from '@/lib/internationalPublic';
import { categories } from '@/data/categories';
import { buildInternationalContent, INTERNATIONAL_PATH, INTERNATIONAL_SOON, type CategoryLabels } from '@/shared/internationalSeo';

// « Ezial International » (/international) : commander sur Ezial depuis
// l'étranger, avec retrait dans un point partenaire. La page n'existe que si
// l'offre est activée en base ; sinon une page « bientôt disponible », jamais
// indexée. Tous les textes viennent de src/shared/internationalSeo.js,
// partagé avec la version statique (scripts/seo/international.mjs, qui porte
// aussi les données structurées Service et FAQPage).

const CANONICAL = `${SITE_URL}${INTERNATIONAL_PATH}`;

const LABELS: CategoryLabels = {
  categories: Object.fromEntries(categories.map((c) => [c.id, c.label])),
  subcategories: Object.fromEntries(categories.flatMap((c) => c.subcategories.map((s) => [s.id, s.label]))),
};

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

function ShopsLink({ light = false }: { light?: boolean }) {
  const { navigate } = useApp();
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate('/boutiques');
  };
  return (
    <a
      href="/boutiques/"
      onClick={onClick}
      className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-7 py-3.5 text-sm font-semibold transition-opacity hover:opacity-90 sm:w-auto ${light ? 'bg-white text-burgundy' : 'bg-burgundy text-white'}`}
    >
      Découvrir les boutiques de Dakar
      <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
    </a>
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

export default function InternationalPage() {
  const info = usePublicInternationalInfo();
  const content = useMemo(() => (info?.enabled ? buildInternationalContent(info, LABELS) : null), [info]);

  useEffect(() => {
    if (!content) return;
    applyHeadTags({
      title: content.title, description: content.description, canonical: CANONICAL,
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

  return (
    <div className="bg-cream text-ink">
      {/* Présentation */}
      <BrandBand patternId="international-hero-pattern">
        <div className="container-pro py-14 sm:py-20 lg:py-24">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-beige">{content.eyebrow}</p>
            <h1 className="mt-4 font-display text-4xl font-semibold leading-[1.1] tracking-tightish sm:text-5xl">{content.h1}</h1>
            <div className="mt-5 space-y-3 text-base leading-relaxed text-white/80 sm:text-lg">
              {content.intro.map((p) => <p key={p}>{p}</p>)}
            </div>
            <div className="mt-8"><ShopsLink light /></div>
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

      {/* Comment ça marche ? */}
      <section aria-labelledby="international-steps" className="container-pro py-14 sm:py-20">
        <div className="max-w-2xl">
          <p className="eyebrow mb-2">En {content.steps.length} étapes</p>
          <h2 id="international-steps" className="section-title">Comment ça marche ?</h2>
        </div>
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

      {/* Pays et villes desservis */}
      {content.countries.length > 0 ? (
        <section aria-labelledby="international-countries" className="border-y border-line bg-white">
          <div className="container-pro py-14 sm:py-20">
            <h2 id="international-countries" className="section-title">Pays et villes desservis</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-2 lg:gap-5">
              {content.countries.map((c) => (
                <section key={c.code} aria-labelledby={`international-country-${c.code}`} className="rounded-2xl border border-line bg-cream/60 p-6">
                  <h3 id={`international-country-${c.code}`} className="font-display text-2xl font-semibold text-ink">{c.name}</h3>
                  {c.fromLabel ? (
                    <p className="mt-2 text-sm text-ink/75">
                      Expédition vers {c.withArticle} à partir de <strong className="font-semibold text-burgundy">{c.fromLabel}</strong>
                      {c.fromXofLabel ? ` (${c.fromXofLabel})` : ''}.
                    </p>
                  ) : null}
                  {c.delay ? <p className="mt-1 text-sm text-ink/60">Délai indicatif : {c.delay}.</p> : null}
                  <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-white">
                    {c.cities.map((ci) => (
                      <li key={ci.name} className="flex items-start gap-3 px-4 py-3">
                        <MapPin size={16} strokeWidth={1.5} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-ink">{ci.name}</p>
                          <p className="text-xs text-ink/60">
                            {ci.fromLabel ? `À partir de ${ci.fromLabel} — ` : ''}{ci.pickupLabel}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Produits expédiables */}
      <section aria-labelledby="international-products" className="container-pro py-14 sm:py-20">
        <div className="max-w-3xl">
          <h2 id="international-products" className="section-title">Quels produits peuvent être expédiés ?</h2>
          <div className="mt-4 space-y-2 text-[15px] leading-relaxed text-ink/75">
            {content.products.lines.map((line) => <p key={line}>{line}</p>)}
            <p className="text-sm text-ink/60">{content.products.check}</p>
          </div>
        </div>
      </section>

      {/* Questions fréquentes (mêmes questions et réponses que les données FAQPage de la page statique) */}
      <section aria-labelledby="international-faq" className="border-t border-line bg-white">
        <div className="container-pro py-14 sm:py-20">
          <div className="mx-auto max-w-3xl">
            <h2 id="international-faq" className="section-title">Questions fréquentes sur Ezial International</h2>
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

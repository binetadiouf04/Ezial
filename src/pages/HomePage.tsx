import { inSubcategory } from '@/shared/subcategories';
import { SEO } from '@/shared/siteInfo';
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/store/AppContext';
import { searchProducts, type Product } from '@/data/products';
import { getShop, type Shop } from '@/data/shops';
import { homeCircleTiles, type HomeCircleTile } from '@/data/categories';
import ProductCard from '@/components/ProductCard';
import { isSoldOut } from '@/lib/stockBadge';
import { useListTracking } from '@/lib/useListTracking';
import { fetchActiveCollections, type HomeCollection } from '@/lib/supabaseCollections';
import ProductCarousel from '@/components/ProductCarousel';
import SwipeRow from '@/components/SwipeRow';
import ShopCard from '@/components/ShopCard';
import HeroCarousel, { type HeroSlide } from '@/components/HeroCarousel';
import DiscoverMarquee, { DiscoverPlaceholder } from '@/components/DiscoverMarquee';
import { rankForYou, rankForTrendingByPopularity, diversifyBySubcategory, capPerSubcategory, variedByShop, withoutShown, balanceWithOfficial } from '@/lib/productRanking';
import { fetchHeroSlides, fetchDiscoverTiles } from '@/lib/supabaseHomeContent';
import { useShoppingSignals } from '@/lib/useShoppingSignals';
import { useProductPopularity } from '@/lib/supabasePopularity';
import { ChevronRight } from 'lucide-react';


// Loaded on demand: renders nothing until an article is published, so its
// code stays out of the main bundle.
const BlogHighlights = lazy(() => import('@/components/BlogHighlights'));
// Phase 1: resolves "official shop" purely from Supabase shops.is_official
// (via getShop's registry) — never a hardcoded id/slug/name. Phase 2 will
// extend RankingContext with buyer-behavior signals; this function itself
// won't need to change.
// Ezial Plus shops (the official Ezial shop is Ezial Plus by default).
const isPlusShop = (shopId: string): boolean => {
  const shop = getShop(shopId);
  return shop?.isPremium === true || shop?.isOfficial === true;
};
const isOfficialShop = (shopId: string): boolean => getShop(shopId)?.isOfficial === true;

// Aperçu de chaque section de l'accueil (demande du 10 déc. 2026) : 8 produits
// sur téléphone (4 lignes de 2), 9 sur tablette (3 lignes de 3), 10 sur
// ordinateur (2 lignes de 5) ; toujours des lignes complètes.
// « Voir tout » mène à la liste complète, sans limite, sur sa propre page. Ce
// plafond ne concerne que l'aperçu de l'accueil, jamais le catalogue.
const HOME_SECTION_LIMIT = 6;
// Rangées horizontales (Mode, Bijoux & accessoires) : produits proposés au défilement.
const HOME_ROW_LIMIT = 12;
const HOME_SHOPS_LIMIT = 12;

// "À découvrir" tiles (static or admin-managed) only point at real content:
// a tile is shown when the page it opens has at least one product of the
// loaded catalog — same matching as the destination page itself
// (CategoryPage: category/subcategory; /promos: isPromo; SearchPage:
// searchProducts' exact matches) — unless it is marked alwaysShow (Tissus).
// Returns null for a route of any other kind (kept as is).
function productsForTile(tile: HomeCircleTile, products: Product[], shops: Shop[]): Product[] | null {
  const [path, query = ''] = tile.route.split('?');
  const clean = path.replace(/\/+$/, '');
  if (clean.startsWith('/categorie/')) {
    const [, , categoryId, subId] = clean.split('/');
    if (!categoryId) return null;
    return products.filter((p) => inSubcategory(p, categoryId, subId));
  }
  if (clean === '/promos') return products.filter((p) => p.isPromo);
  if (clean === '/recherche') {
    const raw = query.startsWith('q=') ? query.slice(2) : '';
    let q = raw;
    try { q = decodeURIComponent(raw); } catch { /* keep the raw text */ }
    if (!q.trim()) return null;
    return searchProducts(q, products, shops).exact;
  }
  return null;
}

// Homepage-only preview row for a product section: a capped selection with
// a "Voir tout" link to the full list, horizontally swipeable on mobile
// instead of wrapping into extra rows.
function HomeProductPreview({
  eyebrow,
  title,
  products,
  seeAllRoute,
  seeAllLabel = 'Voir tout',
  fadeFrom,
  onNavigate,
  priority = false,
  keepOrder = false,
  dark = false,
}: {
  eyebrow: string;
  title: string;
  products: Product[];
  seeAllRoute: string;
  /** Texte court du bouton en bas de section (téléphone). */
  seeAllLabel?: string;
  /** Couleur de départ du dégradé du bord droit de la rangée (ordinateur / iPad en mode ordinateur). */
  fadeFrom?: string;
  onNavigate: (route: string) => void;
  /** Only the first section actually rendered on the page (closest to the
   * fold) should skip lazy loading — marking every section priority would
   * just make all of them compete for bandwidth at once. */
  priority?: boolean;
  /** The list is already ranked (personalised / popularity): keep its order,
   * only capping each subcategory, instead of round-robin diversification. */
  keepOrder?: boolean;
  /** Section sur fond rouge (Promotions) : titres en blanc, fiches sur fond blanc. */
  dark?: boolean;
}) {
  const preview = keepOrder
    ? capPerSubcategory(products, HOME_SECTION_LIMIT, 4)
    : diversifyBySubcategory(products, HOME_SECTION_LIMIT);
  // Ordinateur (≥ 1024 px, iPad en « site pour ordinateur » compris) : même rangée glissante que Vêtements et
  // Bijoux, avec de grandes fiches de taille identique, au lieu de 6 petites fiches serrées. Téléphone et
  // tablette en portrait gardent la grille.
  const selectItem = useListTracking(`accueil-${title}`, `Accueil — ${title}`, []);
  const wide = keepOrder
    ? capPerSubcategory(products, HOME_ROW_LIMIT, 4)
    : diversifyBySubcategory(products, HOME_ROW_LIMIT);
  return (
    <>
      <div className="mb-6"><p className={`eyebrow mb-1.5 ${dark ? '!text-white/80' : ''}`}>{eyebrow}</p><h2 className={`section-title ${dark ? '!text-white' : ''}`}>{title}</h2></div>
      {preview.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center"><p className="text-sm text-ink/50">Aucun produit trouvé.</p></div>
      ) : (
        // 6 produits, lignes complètes : 3 lignes de 2 (téléphone), 2 de 3 (tablette), 1 de 6 (ordinateur).
        <>
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-8 lg:hidden">
            {preview.map((p, i) => dark
              ? <div key={p.id} className="rounded-2xl bg-white p-2 sm:p-3"><ProductCard product={p} priority={priority && i < 4} onSelect={() => selectItem(p, i)} /></div>
              : <ProductCard key={p.id} product={p} priority={priority && i < 4} onSelect={() => selectItem(p, i)} />)}
          </div>
          <div className="hidden lg:block">
            <ProductCarousel products={wide} fadeFrom={fadeFrom} onDark={dark} auto={false} priority={priority} listId={`accueil-${title}`} listName={`Accueil — ${title}`} />
          </div>
        </>
      )}
      {/* Un seul « Voir tout » par section : centré en bas, sur toutes les tailles d'écran (demande du 4 déc. 2026). */}
      {preview.length > 0 && (
        <div className="mt-6 flex justify-center">
          <button onClick={() => onNavigate(seeAllRoute)} className={`btn-see-all-bottom ${dark ? '!bg-white !text-burgundy hover:!bg-cream' : ''}`}>{seeAllLabel} <ChevronRight size={15} aria-hidden="true" /></button>
        </div>
      )}
    </>
  );
}

// Parties de l'accueil sur toute la largeur, séparées par un dégradé continu crème → blanc → beige (demande du
// 10 déc. 2026) : chaque partie commence de la couleur où finit la précédente, la différence se voit sans coupure.
// Couleurs de la charte Ezial (bordeaux #5A0D1E, rouge rubis #8C1024, crème #F8F3EE, beige #D8C6C2), en
// alternance (demande du 10 déc. 2026). Les fonds foncés ont un reflet satiné, comme sur la charte.
const BANDS = [
  { bg: 'ez-band-white-curve', fade: 'from-white', dark: false },          // Vous aimerez (début : blanc, fine courbe rubis)
  { bg: 'ez-band-white-motif', fade: 'from-white', dark: false },          // Vêtements (motif géométrique en filigrane)
  { bg: 'ez-band-ruby-satin', fade: '', dark: true },    // Promotions (rouge, ondulations satinées)
  { bg: 'ez-band-white-curve-left', fade: 'from-white', dark: false },     // Boutiques (blanc, courbe)
  { bg: 'ez-band-beige-motif', fade: 'from-beige/60', dark: false },       // Tendances (beige, motif)
  { bg: 'ez-band-burgundy-satin', fade: '', dark: true },     // Bijoux & accessoires (bordeaux satiné)
  { bg: 'ez-band-white-motif', fade: 'from-white', dark: false },          // Beauté & parfumerie (fin : blanc avec motif)
];
const BAND_FADE = BANDS.map((b) => b.fade);
function bandClass(i: number): string {
  return `-mx-4 px-4 py-10 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 lg:py-14 ${BANDS[i % BANDS.length].bg}`;
}

/** Rangée horizontale de l'accueil (Mode, Bijoux & accessoires) : titre, défilement, « Voir tout ». */
function HomeProductRow({ eyebrow, title, products, seeAllRoute, onNavigate, band }: {
  eyebrow: string; title: string; products: Product[]; seeAllRoute: string; onNavigate: (route: string) => void; band: number;
}) {
  if (products.length === 0) return null;
  const dark = BANDS[band % BANDS.length].dark;
  return (
    <section className={bandClass(band)}>
      <div className="mb-5 flex items-end justify-between gap-3">
        <div><p className={`eyebrow mb-1.5 ${dark ? '!text-white/80' : ''}`}>{eyebrow}</p><h2 className={`section-title ${dark ? '!text-white' : ''}`}>{title}</h2></div>
        <button onClick={() => onNavigate(seeAllRoute)} className={`flex flex-shrink-0 items-center gap-1 text-sm font-medium ${dark ? 'text-white' : 'text-burgundy'}`}>Voir tout <ChevronRight size={15} aria-hidden="true" /></button>
      </div>
      <ProductCarousel products={products} fadeFrom={BAND_FADE[band % BANDS.length]} onDark={dark} listId={`accueil-${title}`} listName={`Accueil — ${title}`} />
    </section>
  );
}

// Static fallback content — used until (or unless) an admin has published
// active rows in hero_slides / home_discover_tiles. Never removed outright:
// an empty Home would be worse than showing this curated default.
// Banner images live in public/hero/, one file per format (phone 750×600,
// iPad 1024×520, computer 1600×600).
const heroFormats = (name: string) => ({
  mobile: `/hero/${name}-mobile.webp`,
  tablet: `/hero/${name}-ipad.webp`,
  desktop: `/hero/${name}-ordinateur.webp`,
});

const staticHeroSlides: HeroSlide[] = [
  {
    id: 'mode-femme',
    alt: 'Looks de fêtes : élégance et style pour les fêtes — mode femme',
    route: '/categorie/vetements/femme',
    images: heroFormats('banniere-1-mode-femme'),
  },
  {
    id: 'mode-homme',
    alt: 'Homme : mode et style au quotidien',
    route: '/categorie/vetements/homme',
    images: heroFormats('banniere-2-mode-homme'),
  },
  {
    // Delivery visual → the delivery page.
    id: 'livraison',
    alt: 'Livraison à Dakar en 4 h à 48 h',
    route: '/info/livraison',
    images: heroFormats('banniere-3-livraison'),
  },
  {
    id: 'beaute',
    alt: 'Beauté : maquillage et soin de la peau',
    route: '/categorie/beaute',
    images: heroFormats('banniere-4-beaute'),
  },
  {
    // Existing « Made in Sénégal » section (same route as its « À découvrir »
    // tile): products their sellers marked « Fait à la main ».
    id: 'made-in-senegal',
    alt: 'Mode modeste et traditionnelle — Made in Sénégal',
    route: '/recherche?q=made in senegal',
    images: heroFormats('banniere-5-made-in-senegal'),
  },
  {
    id: 'parfums',
    alt: 'Parfums de fêtes, pour lui et pour elle',
    route: '/categorie/parfums',
    images: heroFormats('banniere-6-parfums'),
  },
];

export default function HomePage() {
  const { navigate, catalogProducts: allProducts, catalogShops: displayShops, catalogLoading } = useApp();
  // Un produit épuisé (« Sold out ») n'apparaît pas sur l'accueil ; il reste sur sa fiche,
  // sa boutique et sa catégorie, avec son badge, tant que le vendeur ne le supprime pas.
  const products = useMemo(() => allProducts.filter((p) => !isSoldOut(p)), [allProducts]);

  // Collections d'événements (Korité, Tabaski…) activées depuis l'Admin : tout en haut de l'accueil, sous le bandeau.
  const [collections, setCollections] = useState<HomeCollection[]>([]);
  useEffect(() => {
    let cancelled = false;
    void fetchActiveCollections().then((list) => { if (!cancelled) setCollections(list); });
    return () => { cancelled = true; };
  }, []);
  const collectionViews = useMemo(() => {
    const byId = new Map(products.map((p) => [p.id, p]));
    return collections
      .map((c) => ({ ...c, items: c.productIds.map((id) => byId.get(id)).filter((p): p is Product => Boolean(p)) }))
      .filter((c) => c.items.length > 0);
  }, [collections, products]);

  // Hero and "À découvrir" are manually managed from the admin (hero_slides /
  // home_discover_tiles) — the static arrays above/in categories.ts are only
  // ever shown until an admin has published active rows, or if the tables
  // can't be reached (migration not run yet, network error, etc.).
  const [heroSlides, setHeroSlides] = useState<HeroSlide[]>(staticHeroSlides);
  const [discoverTiles, setDiscoverTiles] = useState<HomeCircleTile[]>(homeCircleTiles);

  useEffect(() => {
    let cancelled = false;
    fetchHeroSlides().then(({ slides, error }) => {
      if (cancelled || error) return;
      if (slides.length > 0) setHeroSlides(slides);
    });
    fetchDiscoverTiles().then(({ tiles, error }) => {
      if (cancelled || error) return;
      if (tiles.length > 0) setDiscoverTiles(tiles);
    });
    return () => { cancelled = true; };
  }, []);

  // « Tendances »: what people like most (favorites + purchases, see
  // product_popularity), Ezial Plus shops first; recency for the rest.
  const popularity = useProductPopularity();
  // « Vous aimerez »: from the visitor's own habits (purchases, favorites,
  // cart, recently viewed). Re-ranked when the catalog or the purchase
  // history arrives — not on every favorite/cart toggle, so the section
  // never reshuffles under the visitor's finger.
  const signals = useShoppingSignals();
  const signalsRef = useRef(signals);
  signalsRef.current = signals;
  const purchasedCount = signals.purchasedIds.length;
  // Sections de l'accueil (demande du 10 déc. 2026) : boutiques à tour de rôle, produits variés à chaque visite
  // (Tendances garde l'ordre de popularité), et jamais deux fois le même produit sur la page. Équilibre demandé le
  // 26 déc. 2026 : une carte sur deux pour Ezial Boutique (tenues de fêtes et brumes d'abord), le reste pour les autres.
  const sections = useMemo(() => {
    const shown = new Set<string>();
    const take = (list: Product[], n: number) => {
      const picked = capPerSubcategory(withoutShown(list, shown), n, 4);
      picked.forEach((p) => shown.add(p.id));
      return picked;
    };
    const current = signalsRef.current;
    const balanced = (list: Product[]) => balanceWithOfficial(variedByShop(list, isPlusShop), isOfficialShop);
    const vousAimerez = take(balanceWithOfficial(rankForYou(products, current, isPlusShop), isOfficialShop, new Set([...current.purchasedIds, ...current.cartIds])), HOME_ROW_LIMIT);
    const fashionRow = take(balanced(products.filter((p) => p.category === 'vetements')), HOME_ROW_LIMIT);
    const promos = take(balanced(products.filter((p) => p.isPromo)), HOME_ROW_LIMIT);
    // Tendances : tirage parmi les 30 produits les plus populaires, pour varier à chaque visite.
    const trending = take(variedByShop(rankForTrendingByPopularity(products, popularity, isPlusShop).slice(0, 30), isPlusShop), HOME_ROW_LIMIT);
    const jewelryRow = take(balanced(products.filter((p) => p.category === 'bijoux')), HOME_ROW_LIMIT);
    const beautyProducts = take(balanced(products.filter((p) => p.category === 'beaute' || p.category === 'parfums')), HOME_ROW_LIMIT);
    return { vousAimerez, fashionRow, promos, trending, jewelryRow, beautyProducts };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see comment above (signals read through the ref)
  }, [products, popularity, purchasedCount]);
  const { vousAimerez, fashionRow, promos, trending, jewelryRow, beautyProducts } = sections;
  // "Les boutiques Ezial": only active shops (catalogShops is already
  // filtered to status 'active') with at least one product in the public
  // catalog — never an empty storefront.
  const featuredShops = useMemo(() => {
    const shopIdsWithProducts = new Set(products.map((p) => p.shopId));
    return displayShops.filter((shop) => shopIdsWithProducts.has(shop.id)).slice(0, HOME_SHOPS_LIMIT);
  }, [displayShops, products]);
  // Filtered once the real catalog is known — never while it loads, so a
  // tile is never shown and then withdrawn.
  // A tile without its own image shows the photo of a real product of its
  // destination (e.g. Huiles & brumes).
  const visibleTiles = useMemo(() => {
    if (catalogLoading) return [];
    return discoverTiles.flatMap((tile) => {
      const matches = productsForTile(tile, products, displayShops);
      if (matches !== null && matches.length === 0 && !tile.alwaysShow) return [];
      if (tile.image) return [tile];
      const photo = matches?.map((p) => p.thumbnailUrl || p.images[0]).find(Boolean);
      return photo ? [{ ...tile, image: photo }] : [];
    });
  }, [catalogLoading, discoverTiles, products, displayShops]);

  return (
    <div>
      <h1 className="sr-only">{SEO.homeTitle}</h1>

      {/* Hero + À découvrir intentionally share a tighter rhythm than the
          rest of the page — the goal was to close the gap right under the
          header and right under this circle row specifically, not the
          spacing between the sections further down. */}
      <div className="space-y-4 lg:space-y-6">
        <HeroCarousel slides={heroSlides} />

        {(catalogLoading || visibleTiles.length > 0) && (
          <section>
            <div className="mb-5 flex items-end justify-between"><h2 className="section-title">À découvrir</h2></div>
            {catalogLoading ? <DiscoverPlaceholder tiles={discoverTiles} /> : <DiscoverMarquee tiles={visibleTiles} onNavigate={navigate} />}
          </section>
        )}
      </div>

      <div className="mt-6 lg:mt-10">
        {catalogLoading ? (
          // Never the demo/mock catalog while the real one is still in
          // flight — a plain loading line here instead is what stops an
          // old/fake product from ever flashing on a first visit.
          <section className="min-h-screen py-16 text-center"><p className="text-sm text-ink/45">Chargement des produits…</p></section>
        ) : (
          <>
            {/* Collections d'événements activées depuis l'Admin : première section de produits, sur fond blanc, avant « Vous aimerez ». */}
            {collectionViews.map((c) => (
              <section key={c.id} aria-labelledby={`collection-${c.slug}`} className={bandClass(1)}>
                <div className="mb-5 flex items-end justify-between gap-3">
                  <div>
                    <p className="eyebrow mb-1.5">Collection</p>
                    <h2 id={`collection-${c.slug}`} className="section-title">{c.title}</h2>
                    {c.subtitle && <p className="mt-1.5 text-sm text-ink/60">{c.subtitle}</p>}
                  </div>
                  <button onClick={() => navigate(`/collection/${c.slug}`)} className="flex flex-shrink-0 items-center gap-1 text-sm font-medium text-burgundy">Voir tout <ChevronRight size={15} aria-hidden="true" /></button>
                </div>
                <ProductCarousel products={c.items} fadeFrom={BAND_FADE[1]} auto={false} listId={`accueil-collection-${c.slug}`} listName={`Collection — ${c.title}`} />
              </section>
            ))}

            <section className={bandClass(0)}>
              <HomeProductPreview eyebrow="Selon vos envies" title="Vous aimerez" fadeFrom={BAND_FADE[0]} products={vousAimerez} seeAllRoute="/pour-vous" seeAllLabel="Voir toute la sélection" onNavigate={navigate} priority keepOrder />
            </section>

            <HomeProductRow eyebrow="Mode" title="Vêtements" products={fashionRow} seeAllRoute="/categorie/vetements" onNavigate={navigate} band={1} />

            {promos.length > 0 && (
              <section className={bandClass(2)}>
                <HomeProductPreview eyebrow="Promotions" title="Offres à ne pas manquer" fadeFrom={BAND_FADE[2]} products={promos} seeAllRoute="/promos" seeAllLabel="Voir toutes les offres" onNavigate={navigate} keepOrder dark />
              </section>
            )}

            {featuredShops.length > 0 && (
              <section className={bandClass(3)}>
                <div className="mb-5 flex items-end justify-between gap-3">
                  <div><p className="eyebrow mb-1.5">Boutiques à découvrir</p><h2 className="section-title">Les boutiques Ezial</h2></div>
                  <button onClick={() => navigate('/boutiques')} className="flex flex-shrink-0 items-center gap-1 text-sm font-medium text-burgundy">Voir tout <ChevronRight size={15} aria-hidden="true" /></button>
                </div>
                <SwipeRow fadeFrom={BAND_FADE[0]}>
                  {featuredShops.map((shop) => <div key={shop.id} className="w-[280px] flex-shrink-0 snap-start sm:w-[320px]"><ShopCard shop={shop} /></div>)}
                </SwipeRow>
              </section>
            )}

            <section className={bandClass(4)}>
              <HomeProductPreview eyebrow="Les plus aimés" title="Tendances" fadeFrom={BAND_FADE[4]} products={trending} seeAllRoute="/tendances" seeAllLabel="Voir toutes les tendances" onNavigate={navigate} keepOrder />
            </section>

            <HomeProductRow eyebrow="Accessoires" title="Bijoux & accessoires" products={jewelryRow} seeAllRoute="/categorie/bijoux" onNavigate={navigate} band={5} />

            {/* Blog sur une bande beige, avant la beauté (demande du 2 janv. 2027) ; rien tant qu'aucun article n'est publié. */}
            <Suspense fallback={null}><BlogHighlights className={bandClass(4)} fadeFrom={BAND_FADE[4]} /></Suspense>

            {beautyProducts.length > 0 && (
              <section className={bandClass(6)}>
                <HomeProductPreview eyebrow="Beauté" title="Beauté & parfumerie" fadeFrom={BAND_FADE[6]} products={beautyProducts} seeAllRoute="/categorie/beaute" seeAllLabel="Voir la beauté" onNavigate={navigate} keepOrder />
              </section>
            )}
          </>
        )}

      </div>
        {/* Transition vers le pied de page : vague bordeaux soulignée d'un fil champagne (charte Ezial). */}
        <div aria-hidden="true" className="ez-band-white-motif pointer-events-none -mx-4 -mb-6 sm:-mx-6 lg:-mx-10">
          <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="block h-16 w-full sm:h-20 lg:h-24">
            <path d="M0 70 C 240 20, 480 20, 720 60 S 1200 110, 1440 40 L1440 120 L0 120 Z" fill="#5A0D1E" />
            <path d="M0 70 C 240 20, 480 20, 720 60 S 1200 110, 1440 40" fill="none" stroke="#C4A46B" strokeOpacity="0.7" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
    </div>
  );
}

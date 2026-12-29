import { inSubcategory } from '@/shared/subcategories';
import { soldOutLast } from '@/lib/stockBadge';
import { sortByDate } from '@/lib/productSort';
import { usePersistedState } from '@/lib/usePersistedState';
import { useState, useMemo } from 'react';
import { useApp } from '@/store/AppContext';
import { categoryMap, type CategoryId } from '@/data/categories';
import { variantNameMatchesFilterGroup, type Product } from '@/data/products';
import { getFilters, clothingSizes, kidsShoeSizes, kidsSizes, type FilterGroup } from '@/data/filters';
import { sortSizes } from '@/shared/clothingSizes';
import { canonicalColorName } from '@/data/colors';
import { fabricSaleModeLabels } from '@/data/categories';
import { categoryHeading } from '@/shared/seoText';
import { ALL_SKIN_TYPES } from '@/lib/otherOption';
import ProductGrid from '@/components/ProductGrid';
import { interleaveByShop, isPlusShopOf } from '@/lib/productRanking';
import { getShop } from '@/data/shops';

const isPlusShop = isPlusShopOf(getShop);
import { FilterPanel, FilterDrawer, type SelectedFilters } from '@/components/FilterPanel';
import { SlidersHorizontal, ChevronRight } from 'lucide-react';

// "Popularité" was a sort tier keyed off isTrending — a flag only ever set
// on the static demo catalog (every real Supabase product maps it to
// undefined, see supabaseCatalog.ts), so it silently did nothing for real
// data. Dropped rather than kept as a fake signal; "recent" (real
// createdAt, not the same isNew-boolean bucket either) is the honest
// default instead. "Meilleures évaluations" now uses the real aggregate
// from public.reviews (fetchActiveCatalogFromSupabase), not a fake one.
const sortOptions = [{ id: 'melange', label: 'Sélection variée' }, { id: 'recent', label: 'Plus récents' }, { id: 'ancien', label: 'Plus anciens' }, { id: 'prix-asc', label: 'Prix croissant' }, { id: 'prix-desc', label: 'Prix décroissant' }, { id: 'note', label: 'Meilleures évaluations' }];

const EMPTY_FILTERS: SelectedFilters = {};

export default function CategoryPage({ categoryId, subId }: { categoryId: string; subId?: string }) {
  const { navigate, catalogProducts, catalogShops, catalogLoading } = useApp();
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Filtres et tri gardés pour la session : « Retour » depuis une fiche produit rouvre la catégorie dans le même état.
  const pageKey = `categorie:${categoryId}/${subId ?? ''}`;
  const [selectedFilters, setSelectedFilters] = usePersistedState<SelectedFilters>(`${pageKey}:filtres`, EMPTY_FILTERS, (v) => typeof v === 'object' && v !== null && !Array.isArray(v));
  const [sort, setSort] = usePersistedState<string>(`${pageKey}:tri`, 'melange', (v) => sortOptions.some((o) => o.id === v));

  const cat = categoryMap[categoryId as CategoryId];
  const sub = subId ? cat?.subcategories.find((s) => s.id === subId) : undefined;
  const categoryFilters: FilterGroup[] = getFilters(categoryId, subId);
  // The "type" filter group (Type de vêtement / Type de chaussure...) is the
  // real sub-subcategory list for Vêtements/Chaussures (Traditionnel,
  // Robes, Ensembles...) — reused as-is from filters.ts, never duplicated
  // into a second hardcoded list. Surfaced as chips right on the page (all
  // screen sizes) instead of leaving it discoverable only inside the
  // filters drawer/panel, which is the bug being fixed here.
  const typeFilterGroup = sub ? categoryFilters.find((f) => f.id === 'type') : undefined;
  const toggleTypeFilter = (opt: string) => {
    const current = selectedFilters.type ?? [];
    const next = current.includes(opt) ? current.filter((o) => o !== opt) : [...current, opt];
    setSelectedFilters({ ...selectedFilters, type: next });
  };

  // catalogProducts (real Supabase catalog, official-shop-only for now —
  // see AppContext) — this used to filter the static demo array directly,
  // which meant a real vendor's products never showed up when browsing by
  // category at all, only when linked to directly or found via search.
  const baseProducts: Product[] = useMemo(
    () => catalogProducts.filter((p) => inSubcategory(p, categoryId, subId)),
    [catalogProducts, categoryId, subId],
  );

  // Universal filters — meaningful in every category, never baked into
  // filters.ts's per-category attribute lists. "Boutique" is dynamic: only
  // shops actually present in the current result set, never a stale global
  // shop list a selection here could never match.
  const shopNamesPresent = useMemo(() => {
    const shopIds = new Set(baseProducts.map((p) => p.shopId));
    return catalogShops.filter((s) => shopIds.has(s.id)).map((s) => s.name).sort();
  }, [baseProducts, catalogShops]);

  // Taille des vêtements et pointure des enfants : seulement les tailles réellement proposées dans la
  // catégorie (des dizaines de tailles existent : lettres, EU, jeans…).
  const presentSizes = useMemo(() => {
    const present = (name: RegExp) => sortSizes([...new Set(baseProducts.flatMap((p) => p.variants.filter((v) => name.test(v.name)).flatMap((v) => v.values)))]);
    return { sizes: present(/^taille$/i), kidsShoes: present(/^pointure$/i) };
  }, [baseProducts]);

  const allFilters: FilterGroup[] = useMemo(() => [
    ...categoryFilters
      .map((f) => {
        if (f.options === clothingSizes || f.options === kidsSizes) return { ...f, options: presentSizes.sizes };
        return f.options === kidsShoeSizes ? { ...f, options: presentSizes.kidsShoes } : f;
      })
      .filter((f) => f.options.length > 0),
    { id: 'disponibilite', label: 'Disponibilité', options: ['En stock'] },
    { id: 'promotions', label: 'Promotions', options: ['En promotion'] },
    ...(shopNamesPresent.length > 1 ? [{ id: 'boutique', label: 'Boutique', options: shopNamesPresent, collapsible: true }] : []),
  ], [categoryFilters, shopNamesPresent, presentSizes]);

  // Le filtre « Type » est déjà affiché en puces sous le titre : on ne le répète pas dans le panneau de filtres.
  const panelFilters = useMemo(
    () => (typeFilterGroup && typeFilterGroup.options.length > 0 ? allFilters.filter((f) => f.id !== 'type') : allFilters),
    [allFilters, typeFilterGroup],
  );

  const filtered = useMemo(() => {
    let result = [...baseProducts];
    // Accents retirés avant comparaison : « Matière du bracelet » ↔ matieredubracelet.
    const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
    Object.entries(selectedFilters).forEach(([group, values]) => {
      if (!values?.length) return;
      if (group === 'prix') { result = result.filter((p) => matchesPrice(p.price, values)); }
      else if (group === 'disponibilite') { result = result.filter((p) => p.stock > 0); }
      else if (group === 'promotions') { result = result.filter((p) => p.isPromo); }
      else if (group === 'boutique') {
        const shopIdsByName = new Map(catalogShops.map((s) => [s.name, s.id]));
        const selectedShopIds = new Set(values.map((v) => shopIdsByName.get(v)).filter(Boolean));
        result = result.filter((p) => selectedShopIds.has(p.shopId));
      } else {
        const gnorm = norm(group);
        // Libellé du groupe (« Type de peau », « Type de produit »…) : c'est la
        // clé sous laquelle la caractéristique est enregistrée.
        const labelNorm = norm(allFilters.find((f) => f.id === group)?.label ?? '');
        result = result.filter((p) => {
          // variantNameMatchesFilterGroup also matches "Couleur / Imprimé"
          // (colours and prints as one dimension) and "Motif / Imprimé". Le libellé compte
          // aussi : la pointure est enregistrée « Pointure », pas « Taille ».
          const variantMatch = p.variants.some((v) => (norm(v.name) === gnorm || norm(v.name) === labelNorm || variantNameMatchesFilterGroup(v.name, group)) && v.values.some((val) => values.some((f) => canonicalColorName(f) === canonicalColorName(val))));
          const detailMatch = p.details.some((d) => {
            const dnorm = norm(d.label);
            if (!(dnorm === gnorm || dnorm === labelNorm || dnorm === gnorm.replace(/produit$/, '') || dnorm === gnorm.replace(/decheveu$/, ''))) return false;
            // « Tous types de peau » convient à chaque type de peau filtré.
            if (gnorm === 'peau' && d.value.includes(ALL_SKIN_TYPES)) return true;
            return values.some((val) => d.value.toLowerCase().includes(val.toLowerCase()));
          });
          const fieldMatch = (gnorm === 'texture' && p.texture && values.includes(p.texture)) ||
            (gnorm === 'matiere' && p.hairMaterial && values.includes(p.hairMaterial)) ||
            (gnorm === 'matiere' && p.details.some((d) => norm(d.label) === 'matiere' && values.some((v) => d.value.toLowerCase().includes(v.toLowerCase()))));
          const tissusMatch = (gnorm === 'typetissu' && Boolean(p.fabricType) && values.includes(p.fabricType as string)) ||
            (gnorm === 'modevente' && Boolean(p.saleMode) && values.includes(fabricSaleModeLabels[p.saleMode as keyof typeof fabricSaleModeLabels]));
          const nameMatch = values.some((val) => p.name.toLowerCase().includes(val.toLowerCase()));
          return variantMatch || detailMatch || fieldMatch || tissusMatch || nameMatch;
        });
      }
    });
    switch (sort) {
      case 'prix-asc': result.sort((a, b) => a.price - b.price); break;
      case 'prix-desc': result.sort((a, b) => b.price - a.price); break;
      case 'note': result.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0)); break;
      // « Plus récents » / « Plus anciens » : strictement chronologique, jamais mélangé (demande du 22 déc. 2026).
      case 'recent': return sortByDate(result, 'desc');
      case 'ancien': return sortByDate(result, 'asc');
      // Sans tri choisi : sélection variée, boutiques à tour de rôle, les plus récents d'abord (demande du 10 déc. 2026).
      default: return soldOutLast(interleaveByShop(sortByDate(result, 'desc'), new Set(), isPlusShop));
    }
    return result;
  }, [baseProducts, selectedFilters, sort, catalogShops, allFilters]);

  if (!cat) return <div className="container-pro py-20 text-center text-ink/50">Catégorie introuvable.</div>;

  return (
    <div className="container-pro flex gap-8 py-6">
      <div className="min-w-0 flex-1">
        <nav className="mb-4 flex items-center gap-1.5 text-xs text-ink/40">
          <button onClick={() => navigate('/')} className="hover:text-burgundy">Accueil</button><ChevronRight size={12} />
          <button onClick={() => navigate(`/categorie/${cat.id}`)} className="hover:text-burgundy">{cat.label}</button>
          {sub && <><ChevronRight size={12} /><span className="text-ink/70">{sub.label}</span></>}
        </nav>
        <div className="mb-6">
          <h1 className="font-display text-3xl font-semibold text-ink sm:text-4xl">{sub ? sub.label : categoryHeading(cat.id, cat.label)}</h1>
          <p className="mt-2 text-sm text-ink/55">{filtered.length} produit{filtered.length > 1 ? 's' : ''}</p>
        </div>
        {/* Sous-catégories : une seule ligne qui défile au doigt sur téléphone (pleine largeur), en grille sur ordinateur ; « Tout » en premier, la sous-catégorie ouverte en surbrillance. */}
        {cat.subcategories.length > 0 && (
          <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 no-scrollbar sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:px-0">
            <button onClick={() => navigate(`/categorie/${cat.id}`)} className={`chip flex-shrink-0 whitespace-nowrap ${!sub ? 'chip-active' : ''}`}>Tout</button>
            {cat.subcategories.map((s) => (
              <button key={s.id} onClick={() => navigate(`/categorie/${cat.id}/${s.id}`)} className={`chip flex-shrink-0 whitespace-nowrap ${sub?.id === s.id ? 'chip-active' : ''}`}>{s.label}</button>
            ))}
          </div>
        )}
        {typeFilterGroup && typeFilterGroup.options.length > 0 && (
          <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 no-scrollbar sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:px-0">
            {typeFilterGroup.options.map((opt) => (
              <button key={opt} onClick={() => toggleTypeFilter(opt)} className={`chip flex-shrink-0 whitespace-nowrap ${selectedFilters.type?.includes(opt) ? 'chip-active' : ''}`}>{opt}</button>
            ))}
          </div>
        )}
        <div className="mb-6 flex items-center justify-between gap-3 border-b border-line pb-4">
          <button onClick={() => setFiltersOpen(true)} className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm font-medium text-ink hover:border-ink/30 lg:hidden"><SlidersHorizontal size={16} />Filtres</button>
          <div className="hidden lg:block" />
          <div className="flex items-center gap-2"><span className="hidden sm:inline text-xs text-ink/45">Trier par</span><select value={sort} onChange={(e) => setSort(e.target.value)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink focus:border-burgundy focus:outline-none">{sortOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></div>
        </div>
        <div className="flex gap-8">
          {/* Shown from md (tablet) up, not just lg — on an iPad-width
             screen the content column has plenty of room for this and the
             3-column grid together; only phones need the drawer instead. */}
          <div className="hidden lg:block w-[220px] flex-shrink-0"><div className="sticky top-[96px]"><FilterPanel filters={panelFilters} selected={selectedFilters} onChange={setSelectedFilters} onClear={() => setSelectedFilters({})} /></div></div>
          <div className="min-w-0 flex-1">
            {catalogLoading ? <p className="py-16 text-center text-sm text-ink/45">Chargement des produits…</p> : baseProducts.length === 0 ? (
              <div className="flex flex-col items-center py-16 text-center">
                <p className="text-sm text-ink/60">Pas encore d’article dans cette rubrique.</p>
                <button onClick={() => navigate(sub ? `/categorie/${cat.id}` : '/')} className="btn-outline mt-4">{sub ? `Voir tout : ${cat.label}` : 'Découvrir les produits'}</button>
              </div>
            ) : <ProductGrid products={filtered} columns="withFilters" listId={`categorie-${categoryId}${subId ? '-' + subId : ''}`} listName={subId ? `${cat?.label ?? categoryId} — ${subId}` : (cat?.label ?? categoryId)} />}
          </div>
        </div>
      </div>
      <FilterDrawer open={filtersOpen} onClose={() => setFiltersOpen(false)} filters={panelFilters} selected={selectedFilters} onChange={setSelectedFilters} onClear={() => setSelectedFilters({})} />
    </div>
  );
}

function matchesPrice(price: number, values: string[]): boolean {
  return values.some((v) => {
    if (v.startsWith('Moins de')) { const n = parseInt(v.replace(/[^\d]/g, '')); return price < n; }
    if (v.startsWith('Plus de')) { const n = parseInt(v.replace(/[^\d]/g, '')); return price > n; }
    const nums = v.match(/\d+/g);
    if (nums && nums.length >= 2) { const [min, max] = nums.map(Number); return price >= min && price <= max; }
    return false;
  });
}

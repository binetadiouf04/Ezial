import { useNoIndex } from '@/lib/seoHead';
import { soldOutLast } from '@/lib/stockBadge';
import { shopsWithProducts } from '@/lib/shopListing';
import { trackCommerce } from '@/lib/tracking';
import { sortByDate } from '@/lib/productSort';
import { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '@/store/AppContext';
import { searchProducts } from '@/data/products';
import { categories } from '@/data/categories';
import ProductGrid from '@/components/ProductGrid';
import { interleaveByShop, isPlusShopOf } from '@/lib/productRanking';
import { getShop } from '@/data/shops';

const isPlusShop = isPlusShopOf(getShop);
import ShopCard from '@/components/ShopCard';
import { Search as SearchIcon, X } from 'lucide-react';

type SortId = 'pertinence' | 'recent' | 'ancien' | 'prix-asc' | 'prix-desc' | 'note';
// Same rationale as CategoryPage/ShopPage: no "Popularité", there's no real
// signal for it. "Meilleures évaluations" uses the real public.reviews
// aggregate (fetchActiveCatalogFromSupabase), not a fake one.
const sortOptions: { id: SortId; label: string }[] = [
  { id: 'pertinence', label: 'Pertinence' },
  { id: 'recent', label: 'Plus récents' },
  { id: 'ancien', label: 'Plus anciens' },
  { id: 'prix-asc', label: 'Prix croissant' },
  { id: 'prix-desc', label: 'Prix décroissant' },
  { id: 'note', label: 'Meilleures évaluations' },
];

export default function SearchPage({ query }: { query: string }) {
  const { navigate, catalogProducts, catalogShops, catalogLoading } = useApp();
  const [input, setInput] = useState(query);
  useNoIndex(true); // adresse propre pour le partage, mais jamais dans Google
  const [sort, setSort] = useState<SortId>('pertinence');
  const [enStock, setEnStock] = useState(false);
  const [enPromotion, setEnPromotion] = useState(false);
  const { exact: exactRaw, similar, shops } = searchProducts(query, catalogProducts, shopsWithProducts(catalogShops, catalogProducts));

  const exact = useMemo(() => {
    let result = [...exactRaw];
    if (enStock) result = result.filter((p) => p.stock > 0);
    if (enPromotion) result = result.filter((p) => p.isPromo);
    switch (sort) {
      case 'prix-asc': result.sort((a, b) => a.price - b.price); break;
      case 'prix-desc': result.sort((a, b) => b.price - a.price); break;
      case 'recent': return sortByDate(result, 'desc'); // strictement chronologique, jamais mélangé
      case 'ancien': return sortByDate(result, 'asc');
      case 'note': result.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || (b.reviewCount ?? 0) - (a.reviewCount ?? 0)); break;
      default: return soldOutLast(interleaveByShop(result, new Set(), isPlusShop)); // 'pertinence' : ordre de pertinence, boutiques à tour de rôle
    }
    return result;
  }, [exactRaw, sort, enStock, enPromotion]);

  // Recherche effectuée : une fois par mot recherché, quand les résultats sont connus.
  const searchedTerm = useRef('');
  useEffect(() => {
    const term = query.trim();
    if (catalogLoading || term.length < 2 || searchedTerm.current === term) return;
    searchedTerm.current = term;
    trackCommerce({ type: 'search', term, resultCount: exactRaw.length });
  }, [query, catalogLoading, exactRaw.length]);

  const suggestions = query.trim().length >= 2 ? categories.filter((c) => c.label.toLowerCase().includes(query.toLowerCase())).slice(0, 3) : [];
  const totalCount = exact.length + shops.length;

  const submit = (e: React.FormEvent) => { e.preventDefault(); if (input.trim()) navigate(`/recherche?q=${encodeURIComponent(input.trim())}`); };

  return (
    <div className="container-pro py-6">
      <form onSubmit={submit} className="relative mx-auto mb-8 max-w-2xl">
        <SearchIcon className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink/35" size={18} />
        <input autoFocus type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Rechercher un produit, une boutique..." className="w-full rounded-full border border-line bg-cream/60 py-3 pl-11 pr-12 text-sm focus:border-burgundy focus:bg-white focus:outline-none focus:ring-1 focus:ring-burgundy/20" />
        {input && <button type="button" onClick={() => setInput('')} aria-label="Effacer la recherche" className="absolute right-4 top-1/2 -translate-y-1/2 text-ink/40 hover:text-ink"><X size={18} /></button>}
      </form>
      <div className="mb-6"><h1 className="font-display text-2xl font-semibold text-ink">{query ? `Résultats pour « ${query} »` : 'Recherche'}</h1>{query.trim() && <p className="mt-1 text-sm text-ink/55">{totalCount} résultat{totalCount > 1 ? 's' : ''}</p>}</div>
      {catalogLoading ? (
        // Never claim "no results" while the real catalog hasn't answered
        // yet — that's a false negative, not just a stale product.
        <p className="py-16 text-center text-sm text-ink/45">Chargement des produits…</p>
      ) : (
        <>
          {suggestions.length > 0 && <div className="mb-6 flex flex-wrap gap-2">{suggestions.map((c) => <button key={c.id} onClick={() => navigate(`/categorie/${c.id}`)} className="chip">{c.label}</button>)}</div>}
          {shops.length > 0 && <section className="mb-10"><h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-ink/50">Boutiques</h2><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{shops.map((s) => <ShopCard key={s.id} shop={s} />)}</div></section>}
          {exactRaw.length > 0 && (
            <section className="mb-10">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-ink/50">Produits</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => setEnStock((v) => !v)} className={`chip ${enStock ? 'chip-active' : ''}`}>En stock</button>
                  <button onClick={() => setEnPromotion((v) => !v)} className={`chip ${enPromotion ? 'chip-active' : ''}`}>En promotion</button>
                  <select value={sort} onChange={(e) => setSort(e.target.value as SortId)} className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink focus:border-burgundy focus:outline-none">
                    {sortOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                  </select>
                </div>
              </div>
              {exact.length > 0 ? <ProductGrid products={exact} columns={4} listId="recherche" listName="Résultats de recherche" /> : <p className="text-sm text-ink/45">Aucun produit ne correspond à ces filtres.</p>}
            </section>
          )}
          {exact.length === 0 && shops.length === 0 && exactRaw.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <SearchIcon size={40} className="text-ink/20" /><p className="mt-4 text-sm text-ink/60">{query.trim() ? `Aucun résultat exact pour « ${query} ».` : 'Que cherchez-vous ?'}</p>
              {similar.length === 0 && <p className="mt-1 text-xs text-ink/40">Essayez : parfum, robe, montre, skincare…</p>}
              {similar.length === 0 && <div className="mt-6 flex flex-wrap justify-center gap-2">{categories.slice(0, 6).map((c) => <button key={c.id} onClick={() => navigate(`/categorie/${c.id}`)} className="chip">{c.label}</button>)}</div>}
            </div>
          )}
          {/* Kept clearly separate from real matches — never presented as if it
              answered the search itself, per the "produits similaires" rule. */}
          {similar.length > 0 && (
            <section>
              <h2 className="mb-1 text-sm font-semibold uppercase tracking-wider text-ink/50">Produits similaires</h2>
              <p className="mb-4 text-xs text-ink/40">{exact.length > 0 ? "D'autres produits qui pourraient vous intéresser." : `Pas de correspondance exacte pour « ${query} », voici des produits proches.`}</p>
              <ProductGrid products={similar} columns={4} />
            </section>
          )}
        </>
      )}
    </div>
  );
}

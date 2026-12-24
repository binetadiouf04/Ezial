import type { Product } from '@/data/products';
import ProductCard from './ProductCard';
import { useListTracking } from '@/lib/useListTracking';

export default function ProductGrid({ products, columns = 4, listId, listName }: { products: Product[]; columns?: 2 | 3 | 4 | 5 | 'withFilters'; /** Nom de la liste pour le suivi Google / Meta (liste affichée, produit choisi). */ listId?: string; listName?: string }) {
  const selectItem = useListTracking(listId, listName, products);
  const colClass = { 2: 'grid-cols-2', 3: 'grid-cols-2 sm:grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4', 5: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
    // Page avec panneau de filtres à côté : 3 colonnes sur iPad (portrait et paysage), 4 seulement quand la place existe.
    withFilters: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4' }[columns];
  if (!products.length) return <div className="flex flex-col items-center justify-center py-20 text-center"><p className="text-sm text-ink/50">Aucun produit trouvé.</p></div>;
  // First row (whatever the current breakpoint's column count) loads eager
  // + high priority instead of lazy — it's already in the initial viewport
  // on every listing page (Catégorie/Recherche/Boutique/Favoris...), so
  // deferring it like an offscreen image only delays the page's own LCP.
  return <div className={`grid ${colClass} gap-x-4 gap-y-8 sm:gap-x-5 sm:gap-y-10`}>{products.map((p, i) => <ProductCard key={p.id} product={p} priority={i < 4} onSelect={listId ? () => selectItem(p, i) : undefined} />)}</div>;
}

import type { Product } from '@/data/products';
import ProductCard from './ProductCard';
import SwipeRow from './SwipeRow';
import { useListTracking } from '@/lib/useListTracking';

export default function ProductCarousel({ products, fadeFrom, onDark = false, auto = true, priority = true, listId, listName }: { products: Product[]; fadeFrom?: string; onDark?: boolean; auto?: boolean; priority?: boolean; listId?: string; listName?: string }) {
  const selectItem = useListTracking(listId, listName, []);
  if (products.length === 0) return null;
  return (
    <SwipeRow fadeFrom={fadeFrom} auto={auto}>
      {/* Premières cartes chargées en priorité (iPad affiche plus de cartes d'emblée qu'un téléphone). */}
      {products.map((p, i) => (
        <div key={p.id} className={`w-[160px] flex-shrink-0 snap-start sm:w-[200px] lg:w-[240px] ${onDark ? 'rounded-2xl bg-white p-2' : ''}`}>
          <ProductCard product={p} priority={priority && i < 4} inRow onSelect={listId ? () => selectItem(p, i) : undefined} />
        </div>
      ))}
    </SwipeRow>
  );
}

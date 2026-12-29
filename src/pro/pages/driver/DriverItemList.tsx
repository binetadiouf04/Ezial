import { Package } from 'lucide-react';
import { resolveImageUrl } from '@/lib/supabaseCatalog';
import type { SupplierStopItem } from '@/lib/driverSupplierStopsCore';

/** Articles à prendre à un point de collecte : photo, taille / couleur et quantité, pour préparer les sacs. Jamais de prix. */
export default function DriverItemList({ items }: { items: readonly SupplierStopItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-3 space-y-2" aria-label="Articles à prendre">
      {items.map((item, i) => (
        <li key={i} className="flex items-center gap-3">
          <span className="flex h-16 w-14 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cream">
            {item.imagePath ? <img src={resolveImageUrl(item.imagePath)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Package size={18} className="text-ink/25" aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-sm font-medium leading-snug text-ink">{item.name}</span>
            {item.options && <span className="mt-0.5 block text-sm font-semibold text-burgundy">{item.options}</span>}
          </span>
          <span className="flex-shrink-0 text-base font-semibold text-ink">× {item.quantity}</span>
        </li>
      ))}
    </ul>
  );
}

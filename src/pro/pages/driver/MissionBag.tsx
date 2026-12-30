import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { fetchMissionItems } from '@/lib/supabaseDriverSupplierStops';
import type { SupplierStopItem } from '@/lib/driverSupplierStopsCore';
import { resolveImageUrl } from '@/lib/supabaseCatalog';

/** Livraison en cours, dans une liste : pour qui, et ce qu'il y a dans le sac (sacs sans étiquette). Jamais de prix. */
export default function MissionBag({ missionId, customerName }: { missionId: string; customerName: string }) {
  const [items, setItems] = useState<SupplierStopItem[]>([]);
  useEffect(() => {
    let cancelled = false;
    void fetchMissionItems(missionId).then((m) => { if (!cancelled) setItems([...m.values()].flat()); });
    return () => { cancelled = true; };
  }, [missionId]);
  const name = customerName.trim().split(' ')[0];
  return (
    <span className="my-2 block space-y-2">
      {name && <span className="block text-base font-semibold text-ink">Pour {name}</span>}
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-2.5">
          <span className="flex h-12 w-10 flex-shrink-0 items-center justify-center overflow-hidden rounded-md bg-cream">
            {item.imagePath ? <img src={resolveImageUrl(item.imagePath)} alt="" loading="lazy" className="h-full w-full object-cover" /> : <Package size={16} className="text-ink/25" aria-hidden="true" />}
          </span>
          <span className="min-w-0 flex-1 text-sm leading-snug text-ink">
            <span className="line-clamp-1">{item.name}</span>
            {item.options && <span className="block font-semibold text-burgundy">{item.options}</span>}
          </span>
          <span className="flex-shrink-0 text-sm font-semibold text-ink">× {item.quantity}</span>
        </span>
      ))}
    </span>
  );
}

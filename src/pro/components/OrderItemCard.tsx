import SmartImage from '@/components/SmartImage';
import { formatWaistCm } from '@/lib/waistMeasure';
import { fabricSaleModeUnit, formatFabricQuantity } from '@/data/categories';
import { formatFCFA } from '../data';

// Article d'une commande, côté boutique et Admin : le produit doit être très
// visible pour ne jamais se tromper. Grande photo, nom en gras, choix du client
// (taille, couleur, etc.) en pastilles bien lisibles, quantité en évidence.
export interface OrderItemCardData {
  id: string;
  productName: string;
  imageUrl?: string;
  selectedOptions: Record<string, string>;
  quantity: number;
  unitPrice?: number;
  lineTotal: number;
  saleMode: string | null;
  waistCm: number | null;
}

function formatItemQuantity(item: Pick<OrderItemCardData, 'quantity' | 'saleMode'>): string {
  return item.saleMode
    ? `${formatFabricQuantity(item.quantity)} ${fabricSaleModeUnit[item.saleMode as keyof typeof fabricSaleModeUnit]}`
    : String(item.quantity);
}

export default function OrderItemCard({ item, showTotal = true }: { item: OrderItemCardData; showTotal?: boolean }) {
  const options = Object.entries(item.selectedOptions ?? {}).filter(([, v]) => String(v ?? '').trim() !== '');
  return (
    <div className="flex gap-3 rounded-xl border border-line bg-white p-3">
      {item.imageUrl ? (
        <SmartImage src={item.imageUrl} alt={item.productName} className="h-28 w-24 flex-shrink-0 rounded-lg object-cover sm:h-32 sm:w-28" />
      ) : (
        <div className="flex h-28 w-24 flex-shrink-0 items-center justify-center rounded-lg bg-ink/5 text-[10px] text-ink/40 sm:h-32 sm:w-28">Sans photo</div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-base font-semibold leading-snug text-ink">{item.productName}</p>
          {showTotal && <span className="flex-shrink-0 text-sm font-semibold text-ink">{formatFCFA(item.lineTotal)}</span>}
        </div>
        {options.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {options.map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-1 rounded-lg bg-burgundy px-2.5 py-1 text-sm font-semibold text-white">
                <span className="font-normal text-white/70">{k} :</span> {v}
              </span>
            ))}
          </div>
        )}
        {item.waistCm !== null && (
          <p className="mt-2 inline-flex rounded-lg bg-burgundy/10 px-2.5 py-1 text-sm font-semibold text-burgundy">Tour de taille : {formatWaistCm(item.waistCm)} (à respecter)</p>
        )}
        <p className="mt-2 flex items-center gap-2 text-sm text-ink">
          <span className="rounded-lg bg-ink px-2.5 py-1 text-sm font-bold text-white">Quantité : {formatItemQuantity(item)}</span>
          {item.unitPrice !== undefined && item.quantity > 1 && <span className="text-xs text-ink/45">{formatFCFA(item.unitPrice)} l’unité</span>}
        </p>
      </div>
    </div>
  );
}

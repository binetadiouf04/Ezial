import SmartImage from '@/components/SmartImage';
import { formatWaistCm } from '@/lib/waistMeasure';
import { fabricSaleModeUnit, formatFabricQuantity } from '@/data/categories';
import { formatFCFA } from '../data';
import type { SupplierPrice } from '@/lib/supplierPricesCore';
import SupplierPriceLines from './SupplierPriceLines';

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

export default function OrderItemCard({ item, showTotal = true, supplier }: { item: OrderItemCardData; showTotal?: boolean; /** Prix fournisseur : propriétaire d'Ezial Boutique et admin seulement. */ supplier?: SupplierPrice }) {
  const options = Object.entries(item.selectedOptions ?? {}).filter(([, v]) => String(v ?? '').trim() !== '');
  const qty = formatItemQuantity(item);
  return (
    <div className="flex gap-3 rounded-xl border border-line bg-white p-2.5">
      {item.imageUrl ? (
        <SmartImage src={item.imageUrl} alt={item.productName} className="h-24 w-20 flex-shrink-0 rounded-lg object-cover" />
      ) : (
        <div className="flex h-24 w-20 flex-shrink-0 items-center justify-center rounded-lg bg-ink/5 text-[10px] text-ink/40">Sans photo</div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="text-base font-semibold leading-snug text-ink">{item.productName}</p>
          {/* Quantité : un simple chiffre encadré, comme dans le panier. */}
          <span className="flex h-7 min-w-[1.75rem] flex-shrink-0 items-center justify-center rounded-md border border-ink/25 px-1.5 text-sm font-semibold text-ink" aria-label={`Quantité ${qty}`}>{qty}</span>
        </div>
        {options.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {options.map(([k, v]) => (
              <span key={k} className="rounded-md bg-burgundy/10 px-2 py-0.5 text-sm font-semibold text-burgundy">{v}<span className="sr-only"> ({k})</span></span>
            ))}
          </div>
        )}
        {item.waistCm !== null && (
          <p className="mt-1.5 inline-flex rounded-md bg-burgundy/10 px-2 py-0.5 text-sm font-semibold text-burgundy">Tour de taille : {formatWaistCm(item.waistCm)}</p>
        )}
        {showTotal && <p className="mt-1.5 text-sm text-ink/60">{formatFCFA(item.lineTotal)}</p>}
        {supplier && <SupplierPriceLines prices={[supplier]} className="mt-1.5" />}
      </div>
    </div>
  );
}

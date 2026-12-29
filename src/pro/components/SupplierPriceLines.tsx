import type { SupplierPrice } from '@/lib/supplierPricesCore';
import { formatFCFA } from '../data';

/** « El Capo : 15 000 F · à payer », une ligne par fournisseur. */
export default function SupplierPriceLines({ prices, className = '' }: { prices: readonly SupplierPrice[] | undefined; className?: string }) {
  if (!prices || prices.length === 0) return null;
  return (
    <span className={`block space-y-0.5 ${className}`}>
      {prices.map((p) => (
        <span key={p.supplierName} className="block text-xs text-ink/65">
          {p.supplierName} : <span className="font-semibold text-ink">{p.lineCost === null ? 'prix d’achat manquant' : formatFCFA(p.lineCost)}</span>
          <span className={p.paid ? 'text-green-700' : 'text-amber-700'}> · {p.paid ? 'payé' : 'à payer'}</span>
        </span>
      ))}
    </span>
  );
}

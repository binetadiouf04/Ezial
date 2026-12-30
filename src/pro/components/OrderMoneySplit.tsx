import { useEffect, useState } from 'react';
import { formatFCFA } from '../data';
import { splitOrderMoney, type MoneyRow } from '@/lib/moneySplitCore';
import { fetchOrderMoney } from '@/lib/supabaseMoneySplit';

/** « Qui reçoit quoi » : l'argent des articles d'une commande, séparé entre fournisseurs, boutiques partenaires et Ezial. */
export default function OrderMoneySplit({ orderId, version }: { orderId: string; /** Change quand la commande est relue. */ version: unknown }) {
  const [rows, setRows] = useState<MoneyRow[]>([]);
  useEffect(() => {
    let alive = true;
    void fetchOrderMoney(orderId).then((m) => { if (alive) setRows(m ? splitOrderMoney(m.shops, m.suppliers, m.promoCost) : []); });
    return () => { alive = false; };
  }, [orderId, version]);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="qui-recoit-quoi">
      <h2 id="qui-recoit-quoi" className="mb-3 text-sm font-semibold text-ink">Qui reçoit quoi</h2>
      <ul className="card divide-y divide-line">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <span className="min-w-0"><span className="block font-medium text-ink">{r.name}</span><span className="block text-xs text-ink/50">{r.note}</span></span>
            <span className="flex-shrink-0 font-semibold text-ink">{formatFCFA(r.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink/50">Articles au prix payé, prix promo compris. La livraison est à part.</p>
    </section>
  );
}

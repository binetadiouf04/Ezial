import { useApp } from '@/store/AppContext';
import { formatFCFA } from '@/data/products';
import { orderAwaitingPayment } from '@/lib/orderPayment';

// Panier vide mais commande pas encore payée (retour de Wave ou Max It sans payer) : un bouton pour finir le
// paiement de CETTE commande, au lieu d'un panier vide sans explication (28 déc. 2026, commande 103).
export default function OrderToPay({ onOpen }: { onOpen?: () => void }) {
  const { orders, navigate } = useApp();
  const order = orderAwaitingPayment(orders, Date.now());
  if (!order) return null;
  return (
    <section data-order-to-pay="" aria-label="Commande à payer" className="card mx-auto mb-8 w-full max-w-md p-5 text-left">
      <p className="text-base font-semibold text-ink">Votre commande attend votre paiement</p>
      <p className="mt-1 text-sm text-ink/60">{order.id} · {formatFCFA(order.total)}</p>
      <button type="button" onClick={() => { onOpen?.(); navigate(`/commande/${order.id}`); }} className="btn-primary mt-4 w-full">Payer ma commande</button>
    </section>
  );
}

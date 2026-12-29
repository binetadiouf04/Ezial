import { useEffect, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { fetchPayLinkPath } from '@/lib/payLinkPath';

// Commande passée dans Instagram, Facebook… : on affiche la page de paiement par lien, qui peut être rouverte dans Safari ou
// Chrome sans rien perdre. Aucun paiement n'est lancé ici. Si le lien n'est pas disponible : écran habituel (`children`).
export default function InAppPayRedirect({ order, children }: { order: Order; children: ReactNode }) {
  const { navigate } = useApp();
  const [unavailable, setUnavailable] = useState(false);
  const orderId = order.supabaseOrderId;
  useEffect(() => {
    let alive = true;
    void (orderId ? fetchPayLinkPath(orderId, order.id, order.payment) : Promise.resolve(null)).then((path) => {
      if (!alive) return;
      if (path) navigate(path, { replace: true }); else setUnavailable(true);
    });
    return () => { alive = false; };
  }, [orderId, order.id, order.payment, navigate]);
  if (unavailable) return <>{children}</>;
  return <div className="card mb-5 flex items-center justify-center gap-2 p-5 text-sm text-ink/60" role="status"><Loader2 size={16} className="animate-spin text-burgundy" aria-hidden="true" /> Un instant…</div>;
}

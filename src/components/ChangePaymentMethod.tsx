import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { fetchPayLinkPath } from '@/lib/payLinkPath';

// Wave ou Orange Money ne marche pas : la cliente change de moyen de paiement sur la MÊME commande, sans tout recommencer
// (29 déc. 2026 : une cliente avait créé 3 commandes pour passer de Wave à Orange Money, puis a été bloquée).
export default function ChangePaymentMethod({ order }: { order: Order }) {
  const { navigate } = useApp();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const orderId = order.supabaseOrderId;
  if (!orderId) return null;
  const change = async () => {
    setBusy(true); setFailed(false);
    const path = await fetchPayLinkPath(orderId, order.id);
    setBusy(false);
    if (path) navigate(path); else setFailed(true);
  };
  return (
    <div className="mt-3 text-center">
      <button type="button" onClick={() => void change()} disabled={busy} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-burgundy underline underline-offset-2">
        {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Changer de moyen de paiement
      </button>
      {failed && <p role="alert" className="text-sm text-red-700">Changement impossible pour le moment. <button type="button" onClick={() => navigate('/info/contact')} className="font-medium underline">Contactez-nous</button>.</p>}
    </div>
  );
}

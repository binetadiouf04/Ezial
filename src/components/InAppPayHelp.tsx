import { useEffect, useMemo, useState } from 'react';
import type { Order } from '@/store/AppContext';
import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { fetchPayLinkPath } from '@/lib/payLinkPath';
import OpenInBrowser from './guest/OpenInBrowser';

/** Sous l'écran de paiement, dans Instagram, Facebook… seulement : continuer la même commande dans Safari ou Chrome. */
export default function InAppPayHelp({ order }: { order: Order }) {
  const browser = useMemo(() => detectInAppBrowser(navigator.userAgent), []);
  const [path, setPath] = useState<string | null>(null);
  const orderId = order.supabaseOrderId;
  useEffect(() => {
    if (!browser || !orderId) return;
    let alive = true;
    void fetchPayLinkPath(orderId, order.id, order.payment).then((p) => { if (alive) setPath(p); });
    return () => { alive = false; };
  }, [browser, orderId, order.id, order.payment]);
  return browser && path ? <div className="mb-5"><OpenInBrowser link={`https://www.ezial.net${path}`} browser={browser} /></div> : null;
}

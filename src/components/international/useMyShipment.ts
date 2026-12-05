import { useEffect, useState } from 'react';
import { fetchMyShipment, type MyShipment } from '@/lib/supabaseInternational';

/** Suivi Retrait GP d'une commande (avec son identifiant, utile au suivi Yóbbal) ; null pour une commande locale (ou tant que rien n'est chargé). */
export type MyShipmentWithOrder = MyShipment & { orderId: string };

export function useMyShipment(supabaseOrderId: string | undefined): MyShipmentWithOrder | null {
  const [shipment, setShipment] = useState<MyShipmentWithOrder | null>(null);
  useEffect(() => {
    let alive = true;
    setShipment(null);
    if (!supabaseOrderId) return;
    void fetchMyShipment(supabaseOrderId).then((s) => { if (alive) setShipment(s ? { ...s, orderId: supabaseOrderId } : null); });
    return () => { alive = false; };
  }, [supabaseOrderId]);
  return shipment;
}

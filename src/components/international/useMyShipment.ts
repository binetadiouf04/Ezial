import { useEffect, useState } from 'react';
import { fetchMyShipment, type MyShipment } from '@/lib/supabaseInternational';

/** Suivi Retrait GP d'une commande ; null pour une commande locale (ou tant que rien n'est chargé). */
export function useMyShipment(supabaseOrderId: string | undefined): MyShipment | null {
  const [shipment, setShipment] = useState<MyShipment | null>(null);
  useEffect(() => {
    let alive = true;
    setShipment(null);
    if (!supabaseOrderId) return;
    void fetchMyShipment(supabaseOrderId).then((s) => { if (alive) setShipment(s); });
    return () => { alive = false; };
  }, [supabaseOrderId]);
  return shipment;
}

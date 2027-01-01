import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { formatFCFA } from '../data';

/** Commande internationale : course du livreur jusqu'au siège et son gain (dépôt sans code). Rien tant qu'il n'y a pas de course. */
export default function GpHandoverCode({ orderId }: { orderId: string }) {
  const [info, setInfo] = useState<{ status: string; gain: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc('admin_gp_delivery_code', { p_order_id: orderId }).then(({ data, error }) => {
      const d = data as { status?: unknown; gain?: unknown } | null;
      if (!cancelled && !error && typeof d?.status === 'string') setInfo({ status: d.status, gain: Number(d.gain) || 0 });
    });
    return () => { cancelled = true; };
  }, [orderId]);
  if (!info) return null;
  if (info.status === 'delivered') return <p className="text-sm text-green-700">Déposée au siège par le livreur ({formatFCFA(info.gain)}).</p>;
  return <p className="rounded-lg bg-cream p-3 text-sm text-ink">Course jusqu’au siège : {formatFCFA(info.gain)} pour le livreur. Il confirme lui-même le dépôt, sans code.</p>;
}

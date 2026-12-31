import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { formatFCFA } from '../data';

/** Commande internationale : code à donner au livreur quand il dépose le colis au siège, et son gain. Rien tant qu'il n'y a pas de course. */
export default function GpHandoverCode({ orderId }: { orderId: string }) {
  const [info, setInfo] = useState<{ code: string; status: string; gain: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc('admin_gp_delivery_code', { p_order_id: orderId }).then(({ data, error }) => {
      const d = data as { code?: unknown; status?: unknown; gain?: unknown } | null;
      if (!cancelled && !error && typeof d?.code === 'string') setInfo({ code: d.code, status: String(d.status ?? ''), gain: Number(d.gain) || 0 });
    });
    return () => { cancelled = true; };
  }, [orderId]);
  if (!info) return null;
  if (info.status === 'delivered') return <p className="text-sm text-green-700">Déposée au siège par le livreur ({formatFCFA(info.gain)}).</p>;
  return (
    <div className="rounded-lg bg-cream p-3">
      <p className="text-sm text-ink">Course jusqu’au siège : {formatFCFA(info.gain)} pour le livreur.</p>
      <p className="mt-1 text-sm text-ink">Code à lui donner quand il dépose le colis : <span className="font-mono text-lg font-semibold tracking-widest text-burgundy">{info.code}</span></p>
    </div>
  );
}

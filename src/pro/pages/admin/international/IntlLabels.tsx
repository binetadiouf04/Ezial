import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Loader2, Printer, X } from 'lucide-react';
import type { AdminIntlOrder } from '@/lib/supabaseInternational';
import { labelQrPayload } from '@/lib/adminInternationalCore';

// Étiquettes d'expédition Retrait GP, format 4 × 6 pouces (101,6 × 152,4 mm), une par page.
// Ni prix, ni coût, ni marge : seulement ce qu'il faut pour remettre le colis au bon destinataire.
// Impression : window.print() ; la feuille de style d'impression (src/index.css, « intl-label ») masque tout le
// reste de l'application tant que cette fenêtre est ouverte, et le format de page n'est imposé que pendant ce temps.

type LabelOrder = Pick<AdminIntlOrder, 'orderId' | 'orderNumber' | 'parcelCode' | 'recipientName' | 'recipientPhone' | 'country' | 'city'
  | 'pickupPoint' | 'pickupAddress' | 'pickupPostalCode' | 'pickupPhone' | 'batchReference'>;

const PAGE_STYLE_ID = 'intl-label-page-size';

function Label({ order, qr, index, total }: { order: LabelOrder; qr: string | undefined; index: number; total: number }) {
  return (
    <div className="intl-label-page flex flex-col bg-white text-ink" style={{ width: '4in', height: '6in', padding: '0.22in', boxSizing: 'border-box' }}>
      <div className="flex items-start justify-between gap-2 border-b-2 border-ink pb-2">
        <div>
          <p className="font-logo text-[26px] font-bold leading-none tracking-wide">EZIAL</p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.18em]">Retrait GP · International</p>
        </div>
        <div className="text-right text-[10px] leading-tight">
          {order.batchReference && <p className="font-mono font-semibold">{order.batchReference}</p>}
          {total > 1 && <p>{index + 1} / {total}</p>}
        </div>
      </div>

      <div className="mt-2.5">
        <p className="text-[9px] font-semibold uppercase tracking-wider text-ink/60">Code colis</p>
        <p className="font-mono text-[24px] font-bold leading-tight">{order.parcelCode ?? '—'}</p>
        <p className="text-[9px] font-semibold uppercase tracking-wider text-ink/60 mt-1.5">Commande</p>
        <p className="font-mono text-[17px] font-bold leading-tight">{order.orderNumber || '—'}</p>
      </div>

      <div className="mt-2.5 border-t border-dashed border-ink/40 pt-2">
        <p className="text-[9px] font-semibold uppercase tracking-wider text-ink/60">Destinataire</p>
        <p className="text-[16px] font-bold leading-tight">{order.recipientName || '—'}</p>
        <p className="text-[14px] font-medium">{order.recipientPhone || '—'}</p>
      </div>

      <div className="mt-2 border-t border-dashed border-ink/40 pt-2">
        <p className="text-[9px] font-semibold uppercase tracking-wider text-ink/60">Destination</p>
        <p className="text-[20px] font-bold uppercase leading-tight">{order.city}</p>
        <p className="text-[13px] font-semibold">{order.country}</p>
      </div>

      <div className="mt-2 flex flex-1 items-end justify-between gap-3 border-t border-dashed border-ink/40 pt-2">
        <div className="min-w-0 self-start">
          <p className="text-[9px] font-semibold uppercase tracking-wider text-ink/60">Point de retrait GP</p>
          <p className="text-[13px] font-bold leading-tight">{order.pickupPoint ?? 'À confirmer'}</p>
          {order.pickupAddress && <p className="text-[11px] leading-snug">{order.pickupAddress}</p>}
          {order.pickupPostalCode && <p className="text-[11px] leading-snug">{order.pickupPostalCode} {order.city}</p>}
          {order.pickupPhone && <p className="text-[11px] leading-snug">Tél. {order.pickupPhone}</p>}
        </div>
        {qr ? <img src={qr} alt={`QR code du colis ${order.parcelCode ?? ''}`} className="flex-shrink-0" style={{ width: '1.35in', height: '1.35in' }} /> : <div style={{ width: '1.35in', height: '1.35in' }} />}
      </div>
    </div>
  );
}

export default function LabelPrintDialog({ orders, title, onClose }: { orders: LabelOrder[]; title: string; onClose: () => void }) {
  const [qrs, setQrs] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const ready = orders.every((o) => qrs[o.orderId]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(orders.map(async (o) => [o.orderId, await QRCode.toDataURL(labelQrPayload(o), { margin: 1, width: 320, errorCorrectionLevel: 'M' })] as const))
      .then((pairs) => { if (!cancelled) setQrs(Object.fromEntries(pairs)); })
      .catch(() => { if (!cancelled) setError('QR codes impossibles à générer. Réessayez.'); });
    return () => { cancelled = true; };
  }, [orders]);

  // Pendant que la fenêtre est ouverte : l'impression ne montre que les étiquettes, au format 4 × 6 pouces.
  useEffect(() => {
    document.body.classList.add('intl-label-printing');
    let style = document.getElementById(PAGE_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = PAGE_STYLE_ID;
      style.textContent = '@media print { @page { size: 4in 6in; margin: 0; } }';
      document.head.appendChild(style);
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('intl-label-printing');
      document.getElementById(PAGE_STYLE_ID)?.remove();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const missingCode = orders.filter((o) => !o.parcelCode).length;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4" onClick={onClose}>
        <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-cream sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-3 border-b border-line p-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
              <p className="text-xs text-ink/50">{orders.length} étiquette{orders.length > 1 ? 's' : ''} · format 4 × 6 pouces (101,6 × 152,4 mm), une par page</p>
            </div>
            <button onClick={onClose} className="rounded-full p-1.5 text-ink/50 hover:bg-ink/5" aria-label="Fermer"><X size={18} /></button>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {error && <p className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{error}</p>}
            {missingCode > 0 && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{missingCode} commande{missingCode > 1 ? 's n’ont' : ' n’a'} pas encore de code colis (commande antérieure à la tarification au poids) : le numéro de commande reste lisible et encodé.</p>}
            {orders.map((o, i) => (
              <div key={o.orderId} className="mx-auto overflow-hidden rounded-lg border-2 border-ink/70 bg-white" style={{ width: 'calc(4in * 0.82)', height: 'calc(6in * 0.82)' }}>
                <div style={{ transform: 'scale(0.82)', transformOrigin: 'top left' }}>
                  <Label order={o} qr={qrs[o.orderId]} index={i} total={orders.length} />
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button onClick={() => window.print()} disabled={!ready || orders.length === 0} className="btn-primary w-full">
              {!ready ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Imprimer {orders.length > 1 ? `les ${orders.length} étiquettes` : 'l’étiquette'}
            </button>
            <p className="mt-2 text-center text-[11px] text-ink/45">Dans la fenêtre d’impression : format 4 × 6 po (ou 101,6 × 152,4 mm), marges « aucune », échelle 100 %.</p>
          </div>
        </div>
      </div>
      {createPortal(
        <div id="intl-label-print-root" aria-hidden="true">
          {orders.map((o, i) => <Label key={o.orderId} order={o} qr={qrs[o.orderId]} index={i} total={orders.length} />)}
        </div>,
        document.body,
      )}
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { Loader2, Printer, X } from 'lucide-react';
import { shippingLabelSvg } from '@/shared/shippingLabel';
import type { TicketDetail } from '@/lib/supabaseOps';
import { ticketLabelData, ticketQrPayload } from '@/lib/ticketLabel';

// Étiquettes d'expédition Ezial (moteur validé : src/shared/shippingLabel.js), 4 × 6 pouces, une par page.
// Une commande = un colis. L'impression (window.print) ne modifie aucun statut ; une réimpression donne la même
// étiquette (mêmes données, même identifiant, même QR). Jamais de code secret de remise.
// Impression : la classe « ship-label-printing » sur <body> et les règles « ship-label » de src/index.css masquent tout
// le reste de l'application ; le format de page (@page 4in 6in, marge 0) n'est imposé que tant que la fenêtre est ouverte.

const PAGE_STYLE_ID = 'ship-label-page-size';
const FILL_KEY = 'ezial-label-fill';
const pageRule = (fill: boolean) => `@media print { @page { size: ${fill ? 'auto' : '4in 6in'}; margin: 0; } }`;
const FONT = "Helvetica, Arial, 'Liberation Sans', sans-serif";

function qrMatrix(payload: string): boolean[][] {
  const m = QRCode.create(payload, { errorCorrectionLevel: 'M' }).modules;
  return Array.from({ length: m.size }, (_, r) => Array.from({ length: m.size }, (_, c) => Boolean(m.get(r, c))));
}

function makeMeasure(): (text: string, size: number, bold: boolean) => number {
  const ctx = document.createElement('canvas').getContext('2d');
  return (text, size, bold) => {
    if (!ctx) return text.length * size * (bold ? 0.6 : 0.52);
    ctx.font = `${bold ? 700 : 400} ${size}px ${FONT}`;
    return ctx.measureText(text).width;
  };
}

/** Papillon noir en data: URL (l'image est alors embarquée dans l'étiquette, prête à l'impression) ; URL absolue sinon. */
async function loadLogoHref(): Promise<string> {
  const url = `${window.location.origin}/icons/papillon-noir.png`;
  try {
    const res = await fetch(url);
    if (!res.ok) return url;
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : url);
      reader.onerror = () => resolve(url);
      reader.readAsDataURL(blob);
    });
  } catch {
    return url;
  }
}

export default function ShippingLabelPrint({ tickets, onClose, title = 'Étiquette d’expédition' }: { tickets: TicketDetail[]; onClose: () => void; title?: string }) {
  const [logoHref, setLogoHref] = useState<string | null>(null);
  // Papier plus grand que l'étiquette (A4, A5) : par défaut l'étiquette garde sa taille réelle, centrée ; l'option la fait remplir la feuille.
  const [fill, setFill] = useState<boolean>(() => { try { return window.localStorage.getItem(FILL_KEY) === '1'; } catch { return false; } });

  useEffect(() => {
    let cancelled = false;
    void loadLogoHref().then((href) => { if (!cancelled) setLogoHref(href); });
    return () => { cancelled = true; };
  }, []);

  const labels = useMemo(() => {
    if (!logoHref) return null;
    const measure = makeMeasure();
    return tickets.map((t) => {
      try {
        return { id: t.orderId, svg: shippingLabelSvg({ ...ticketLabelData(t), logoHref }, qrMatrix(ticketQrPayload(t)), measure), error: '' };
      } catch {
        return { id: t.orderId, svg: '', error: `Étiquette ${t.orderNumber} impossible à générer.` };
      }
    });
  }, [tickets, logoHref]);

  const ready = labels !== null && labels.every((l) => l.svg);

  // Pendant que la fenêtre est ouverte : l'impression ne montre que les étiquettes, au format 4 × 6 pouces.
  useEffect(() => {
    document.body.classList.add('ship-label-printing');
    let style = document.getElementById(PAGE_STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = PAGE_STYLE_ID;
      style.textContent = pageRule(false);
      document.head.appendChild(style);
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('ship-label-printing');
      document.getElementById(PAGE_STYLE_ID)?.remove();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // L'option « remplir la feuille » change le format de page demandé (papier choisi dans la fenêtre d'impression) et la mise en page.
  useEffect(() => {
    document.body.classList.toggle('ship-label-fill', fill);
    const style = document.getElementById(PAGE_STYLE_ID);
    if (style) style.textContent = pageRule(fill);
    try { window.localStorage.setItem(FILL_KEY, fill ? '1' : '0'); } catch { /* stockage indisponible : l'option n'est pas retenue */ }
    return () => { document.body.classList.remove('ship-label-fill'); };
  }, [fill]);

  const count = tickets.length;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4" onClick={onClose}>
        <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl bg-cream sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between gap-3 border-b border-line p-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-ink">{title}</h2>
              <p className="text-xs text-ink/50">{count} étiquette{count > 1 ? 's' : ''} · format 4 × 6 pouces (101,6 × 152,4 mm), une par page</p>
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-1.5 text-ink/50 hover:bg-ink/5" aria-label="Fermer"><X size={18} /></button>
          </div>
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {!labels && <div className="py-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>}
            {labels?.map((l) => (
              l.error
                ? <p key={l.id} className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{l.error}</p>
                : <div key={l.id} className="ship-label-preview mx-auto w-full max-w-[4in] overflow-hidden rounded-lg border-2 border-ink/70 bg-white" style={{ aspectRatio: '2 / 3' }} dangerouslySetInnerHTML={{ __html: l.svg }} />
            ))}
          </div>
          <div className="border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <label className="mb-3 flex cursor-pointer items-start gap-2 text-sm text-ink/70">
              <input type="checkbox" checked={fill} onChange={(e) => setFill(e.target.checked)} className="mt-0.5 h-4 w-4 accent-burgundy" />
              <span>Remplir toute la feuille <span className="block text-[11px] text-ink/45">Pour une feuille A4 ou A5 : l'étiquette est agrandie et centrée. Sinon, elle garde sa taille réelle (4 × 6 po), centrée en haut.</span></span>
            </label>
            <button type="button" onClick={() => window.print()} disabled={!ready || count === 0} className="btn-primary w-full">
              {!ready ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} Imprimer {count > 1 ? `les ${count} étiquettes` : 'l’étiquette'}
            </button>
            <p className="mt-2 text-center text-[11px] text-ink/45">Dans la fenêtre d’impression : choisissez votre papier (4 × 6 po pour une imprimante d’étiquettes, A4 ou A5 sinon), marges « aucune », échelle 100 %. L’impression ne change aucun statut.</p>
          </div>
        </div>
      </div>
      {createPortal(
        <div id="ship-label-print-root" aria-hidden="true">
          {labels?.filter((l) => l.svg).map((l) => <div key={l.id} className="ship-label-page" dangerouslySetInnerHTML={{ __html: l.svg }} />)}
        </div>,
        document.body,
      )}
    </>
  );
}

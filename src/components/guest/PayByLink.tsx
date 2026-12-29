import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { formatFCFA } from '@/data/products';
import { paymentMethods } from '@/data/payments';
import { fetchOpenPaymentMethods, visibleMethodIds, type OpenPaymentMethods } from '@/lib/paymentMethodsOpen';
import { startLinkPayment } from '@/lib/orderPayLink';
import { isHandheld } from '@/lib/orderPayment';
import type { OrangeQr } from '@/lib/supabaseOrangeMoney';

const LOGOS: Record<string, string> = { wave: '/paiement/wave.png', orange_money: '/paiement/orange-money.png' };

// Lien de paiement envoyé par Ezial (28 déc. 2026) : la cliente touche Wave ou Orange Money, rien d'autre à remplir.
// La page est relue toutes les 4 s par TrackOrderByKey : « payé » n'apparaît que lorsque la base l'a confirmé.
export default function PayByLink({ orderNumber, trackingKey, total, deadline, startWith = null }: { orderNumber: string; trackingKey: string; total: number; deadline: string | null; /** Moyen déjà choisi : ouvert une seule fois, sans le redemander. */ startWith?: 'wave' | 'orange_money' | null }) {
  const [open, setOpen] = useState<OpenPaymentMethods | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [qr, setQr] = useState<OrangeQr | null>(null);
  const handheld = useMemo(() => isHandheld(navigator.userAgent, window.matchMedia?.('(pointer: coarse)').matches ?? false), []);
  useEffect(() => {
    let alive = true;
    void fetchOpenPaymentMethods().then((m) => { if (alive) setOpen(m); });
    return () => { alive = false; };
  }, []);
  // Page Wave quittée par « Retour » (page restée en mémoire) : le bouton redevient utilisable.
  useEffect(() => {
    const reset = () => setBusy(null);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  const pay = async (id: 'wave' | 'orange_money') => {
    setBusy(id); setError('');
    const r = await startLinkPayment(orderNumber, trackingKey, id);
    if ('error' in r) { setBusy(null); setError(r.error); return; }
    if (r.kind === 'wave') { setQr(null); window.location.assign(r.url); return; }
    setBusy(null);
    setQr(r.qr);
  };

  const payRef = useRef(pay);
  payRef.current = pay;
  useEffect(() => {
    if (!startWith) return;
    const key = `ezial-paiement-direct-${orderNumber}`;
    try {
      if (window.sessionStorage.getItem(key)) return; // retour de Wave sans payer : la cliente choisit elle-même
      window.sessionStorage.setItem(key, '1');
    } catch { return; }
    void payRef.current(startWith);
  }, [startWith, orderNumber]);

  const ids = visibleMethodIds(paymentMethods.map((m) => m.id), open);
  const appLink = qr?.maxitLink ?? qr?.omLink ?? null;
  return (
    <section className="card p-5" aria-labelledby="payer-lien">
      <h2 id="payer-lien" className="text-base font-semibold text-ink">Payer ma commande</h2>
      <p className="mt-1 text-2xl font-semibold text-ink">{formatFCFA(total)}</p>
      <p className="mt-1 text-sm text-ink/60">Livraison comprise.</p>
      {error && <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-lg bg-red-50 p-3 text-sm text-red-700"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {error}</p>}
      <div className="mt-4 space-y-2">
        {paymentMethods.filter((m) => ids.includes(m.id)).map((m) => (
          <button key={m.id} type="button" disabled={busy !== null} onClick={() => void pay(m.id as 'wave' | 'orange_money')} className="opt-row min-h-[60px] items-center !p-4 disabled:opacity-60">
            <img src={LOGOS[m.id]} alt="" width={28} height={28} className="h-7 w-7 flex-shrink-0 rounded-md object-cover" />
            <span className="text-sm font-medium text-ink">Payer avec {m.label}</span>
            {busy === m.id && <Loader2 size={17} className="ml-auto animate-spin text-burgundy" aria-hidden="true" />}
          </button>
        ))}
      </div>
      {qr && (
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          {handheld && appLink && <a href={appLink} className="btn-primary w-full">Ouvrir {qr.maxitLink ? 'Max It' : 'Orange Money'}</a>}
          {qr.qrCode && (
            <div className="flex flex-col items-center gap-2">
              <img src={`data:image/png;base64,${qr.qrCode}`} alt={`QR code de paiement Orange Money de ${formatFCFA(total)}`} width={220} height={220} className="h-[220px] w-[220px] object-contain [image-rendering:pixelated]" />
              <p className="text-center text-sm text-ink/60">Ou scannez ce code avec Max It ou Orange Money.</p>
            </div>
          )}
        </div>
      )}
      <p className="mt-4 flex items-start gap-2 text-sm text-ink/60" role="status">
        <Loader2 size={14} className="mt-0.5 flex-shrink-0 animate-spin text-burgundy" aria-hidden="true" /> Déjà payé ? Veuillez patienter, ne payez pas deux fois.
      </p>
      {deadline && <p className="mt-2 text-xs text-ink/50">Lien valable jusqu’au {new Date(deadline).toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} (heure de Dakar).</p>}
    </section>
  );
}

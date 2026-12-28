import { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy, Link2, Loader2, MessageCircle, Phone, QrCode } from 'lucide-react';
import { formatFCFA } from '../data';
import { telHref } from '@/utils/geo';
import { whatsappLink } from '@/lib/sellerContactCore';
import { paidMessage, reminderMessage } from '@/lib/failedOrdersCore';
import { createPaymentLink, recordManualPayment } from '@/lib/supabaseAdminFailedOrders';
import type { AdminFailedOrder } from '@/lib/supabaseAdminData';

// Récupérer une vente dont le paiement n'a pas abouti (demande de la personne, 28 déc. 2026) :
//   1. lien de paiement (Wave, Orange Money, QR) envoyé sur WhatsApp : la commande se valide seule ;
//   2. en secours, « J'ai reçu le paiement » : validation à la main, après vérification du compte.
export default function FailedOrderActions({ order, products }: { order: AdminFailedOrder; products: string[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState('');
  const [manual, setManual] = useState(false);
  const [method, setMethod] = useState<'wave' | 'orange_money' | null>(null);
  const [checked, setChecked] = useState(false);
  const [paid, setPaid] = useState('');

  const run = async (job: () => Promise<{ link: string } | { error: string }>, done: (link: string) => void) => {
    setBusy(true); setError('');
    const r = await job();
    setBusy(false);
    if ('error' in r) { setError(r.error); return; }
    done(r.link);
  };
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { window.prompt('Copiez le lien :', text); }
  };
  const showQr = async () => {
    if (qr) { setQr(''); return; }
    try {
      const { default: QRCode } = await import('qrcode');
      setQr(await QRCode.toDataURL(link, { width: 720, margin: 3, errorCorrectionLevel: 'M' }));
    } catch { setError('Code QR impossible à afficher. Envoyez le lien.'); }
  };

  if (paid) {
    const wa = whatsappLink(order.phone, paidMessage(order.firstName, paid));
    return (
      <div className="mt-3 space-y-2 rounded-lg bg-green-50 p-3" role="status">
        <p className="flex items-center gap-1.5 text-sm font-medium text-green-800"><CheckCircle2 size={16} aria-hidden="true" /> Commande validée, à préparer</p>
        {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-[44px] w-full gap-1.5"><MessageCircle size={15} aria-hidden="true" /> Envoyer la confirmation et le suivi</a>}
      </div>
    );
  }

  const wa = link ? whatsappLink(order.phone, reminderMessage(order.firstName, products, { link, total: formatFCFA(order.totalAmount) })) : null;
  return (
    <div className="mt-3 space-y-2">
      {error && <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {error}</p>}
      {!link ? (
        <button type="button" disabled={busy} onClick={() => void run(() => createPaymentLink(order.id), setLink)} className="btn-primary min-h-[44px] w-full gap-1.5">
          {busy && !manual ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />} Créer le lien de paiement
        </button>
      ) : (
        <div className="space-y-2 rounded-lg bg-cream/70 p-3">
          <p className="text-xs text-ink/60">Lien prêt, valable 24 h. L’article est réservé.</p>
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-[44px] w-full gap-1.5"><MessageCircle size={15} aria-hidden="true" /> Envoyer sur WhatsApp</a>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void copy(link)} className="btn-outline min-h-[44px] gap-1.5">{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />} {copied ? 'Copié' : 'Copier'}</button>
            <button type="button" onClick={() => void showQr()} aria-expanded={!!qr} className="btn-outline min-h-[44px] gap-1.5"><QrCode size={15} aria-hidden="true" /> Code QR</button>
          </div>
          {qr && (
            <div className="text-center">
              <img src={qr} alt={`Code QR de paiement de la commande ${order.orderNumber}`} width={240} height={240} className="mx-auto h-60 w-60 rounded-lg bg-white" />
              <p className="mt-1 text-xs text-ink/55">Appuyez longtemps sur l’image pour l’envoyer.</p>
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {order.phone && <a href={telHref(order.phone)} className="btn-outline min-h-[44px] gap-1.5"><Phone size={15} aria-hidden="true" /> Appeler</a>}
        <button type="button" onClick={() => setManual((v) => !v)} aria-expanded={manual} className="btn-outline min-h-[44px]">Déjà payé</button>
      </div>
      {manual && (
        <div className="space-y-3 rounded-lg border border-line p-3">
          <p className="text-sm text-ink">Reçu <strong>{formatFCFA(order.totalAmount)}</strong> par :</p>
          <div role="radiogroup" aria-label="Moyen du paiement reçu" className="grid grid-cols-2 gap-2">
            {([['wave', 'Wave'], ['orange_money', 'Orange Money']] as const).map(([id, label]) => (
              <button key={id} type="button" role="radio" aria-checked={method === id} onClick={() => setMethod(id)} className={`min-h-[44px] rounded-lg border px-2 text-sm font-medium ${method === id ? 'border-burgundy bg-burgundy/5 text-burgundy' : 'border-line text-ink/70'}`}>{label}</button>
            ))}
          </div>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink/75">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            J’ai vérifié sur mon compte que l’argent est bien arrivé.
          </label>
          <button type="button" disabled={!method || !checked || busy} onClick={() => method && void run(() => recordManualPayment(order.id, method, order.totalAmount), setPaid)} className="btn-primary min-h-[44px] w-full gap-1.5 disabled:cursor-not-allowed">
            {busy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />} Valider la commande
          </button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, MapPin, Search, Store, Truck } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { formatFCFA } from '@/data/products';
import { trackOrder } from '@/lib/guestCheckout';
import { isUsablePhone, normalizeOrderNumber, trackingLink, type TrackedOrder, type TrackResult } from '@/lib/guestCheckoutCore';
import { toPickupStepStatus, toShopPrepStatus } from '@/lib/supabaseCustomerOrders';
import { computeDeliveryStepStatus } from '@/data/orderStatusLabels';
import { trackOnce } from '@/lib/tracking';
import { isTrackablePurchase } from '@/lib/trackingCore';
import { formatDeliveryWish } from '@/lib/deliveryDay';
import { DeliveryTimeline, IntlTimeline, PickupTimeline } from '@/components/OrderTimeline';
import { DeliveryCodeCard } from '@/components/OrderParts';
import SaveTrackingLink from './SaveTrackingLink';
import PayByLink from './PayByLink';
import OpenInBrowser from './OpenInBrowser';
import { detectInAppBrowser } from '@/lib/inAppBrowser';
import PhoneField from '@/components/PhoneField';
import SmartImage from '@/components/SmartImage';
import { productPhoto } from '@/lib/colorPhotoCore';

const REFRESH_MS = 30_000;
const INTL_INCIDENTS: Record<string, string> = {
  delayed: 'Votre colis a du retard.', customs: 'Votre colis est retenu à la douane.', unclaimed: 'Votre colis vous attend toujours.',
  lost: 'Votre colis est recherché.', damaged: 'Votre colis a été abîmé.',
};

/** « N° de commande + téléphone » : sans compte ni lien. Le serveur répond pareil si l'un des deux est faux. */
export function TrackOrderForm({ orderNumber, onFound }: { orderNumber?: string; onFound: (order: TrackedOrder, phone: string) => void }) {
  const [number, setNumber] = useState(orderNumber ?? '');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setError('');
    const n = normalizeOrderNumber(number);
    if (!n) { setError('Numéro de commande invalide. Exemple : EZI-261228-000123.'); return; }
    if (!isUsablePhone(phone)) { setError('Entrez le numéro de téléphone donné à la commande.'); return; }
    setLoading(true);
    const r = await trackOrder(n, { phone });
    setLoading(false);
    if (typeof r === 'object') { onFound(r.order, phone); return; }
    setError(r === 'limited' ? 'Trop d’essais. Réessayez dans une heure, ou ouvrez votre lien de suivi.'
      : r === 'error' ? 'Connexion impossible. Réessayez dans un instant.' : 'Aucune commande avec ce numéro et ce téléphone.');
  };

  return (
    <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {!orderNumber && (
        <div>
          <label htmlFor="suivi-numero" className="mb-1.5 block text-xs font-medium text-ink/60">Numéro de commande</label>
          <input id="suivi-numero" className="input-field font-mono" autoCapitalize="characters" autoComplete="off" placeholder="EZI-261228-000123" value={number} onChange={(e) => setNumber(e.target.value)} />
        </div>
      )}
      <div>
        <span className="mb-1.5 block text-xs font-medium text-ink/60">Téléphone donné à la commande</span>
        <PhoneField value={phone} onChange={setPhone} />
      </div>
      {error && <p role="alert" className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {error}</p>}
      <button type="submit" disabled={loading} className="btn-primary w-full gap-2">{loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} aria-hidden="true" />} Voir ma commande</button>
    </form>
  );
}

/** État d'une commande ouverte par son lien privé ou par n° + téléphone. Aucun nom, téléphone ni adresse précise. */
export function TrackedOrderView({ order, link, thanks = false, payKey }: { order: TrackedOrder; /** Lien privé à garder (ouverture par la clé). */ link?: string; /** Juste après le paiement. */ thanks?: boolean; /** Clé du lien privé : permet de payer sans connexion. */ payKey?: string }) {
  const { catalogProducts } = useApp();
  const cancelled = order.status === 'cancelled';
  const awaiting = !cancelled && order.paymentRequired && order.paymentStatus !== 'paid';
  const shops = order.shops.filter((s) => s.status !== 'cancelled');
  const deliveries = order.international ? [] : shops.filter((s) => s.type === 'delivery');
  const step = computeDeliveryStepStatus({
    status: order.status, shopFulfillments: shops.map((s) => ({ type: s.type, status: toShopPrepStatus(s.status) })),
  } as unknown as Order, order.missionStatus);
  const live = !cancelled && !awaiting;
  const inApp = detectInAppBrowser(navigator.userAgent);
  // Moyen déjà choisi à la commande (…&payer=wave) : ouvert directement dans Safari ou Chrome.
  const asked = new URLSearchParams(window.location.search).get('payer');
  const payMethod = asked === 'wave' || asked === 'orange_money' ? asked : null;
  const payable = awaiting && !!payKey && order.full && !order.international && !!order.paymentDeadline && Date.parse(order.paymentDeadline) > Date.now() + 60_000;

  return (
    <div className="container-pro max-w-xl py-8">
      <header className="mb-6 text-center">
        {thanks && live && <CheckCircle2 size={36} strokeWidth={1.5} className="mx-auto mb-2 text-green-700" aria-hidden="true" />}
        <h1 className="font-display text-2xl font-semibold text-ink">{thanks && live ? 'Paiement reçu, merci !' : cancelled ? 'Commande annulée' : payable ? 'Votre commande est prête !' : awaiting ? 'Paiement en attente' : 'Suivi de commande'}</h1>
        <p className="mt-1 font-mono text-sm text-ink/55">{order.orderNumber}</p>
        {awaiting && !payable && <p className="mt-2 text-sm text-ink/65">Le paiement n’est pas encore confirmé. Terminez-le sur le téléphone utilisé pour commander.</p>}
      </header>
      <div className="space-y-4">
        {payable && <PayByLink orderNumber={order.orderNumber} trackingKey={payKey} total={order.total} deadline={order.paymentDeadline} startWith={payMethod} />}
        {payable && inApp && link && <OpenInBrowser link={link} browser={inApp} />}
        {live && order.deliveryCode && <DeliveryCodeCard code={order.deliveryCode} />}
        {live && order.international && (
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-1.5 text-sm font-semibold text-ink"><Truck size={15} className="text-burgundy" aria-hidden="true" /> Expédition vers {[order.international.city, order.international.country].filter(Boolean).join(', ') || 'l’étranger'}</h2>
            {order.international.incident && <p role="status" className="mb-4 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{INTL_INCIDENTS[order.international.incident] ?? 'Un incident concerne votre colis.'} Écrivez-nous : contact@ezial.net</p>}
            <IntlTimeline status={order.international.status} city={order.international.city} dates={order.international.dates} />
            {order.international.arrival ? (
              <div className="mt-4 border-t border-line pt-3 text-sm">
                <p className="font-medium text-ink">Où récupérer votre colis</p>
                <p className="mt-1 whitespace-pre-line text-ink/70">{order.international.arrival.address}</p>
                {order.international.arrival.phone && <a href={`tel:${order.international.arrival.phone.replace(/[^+0-9]/g, '')}`} className="mt-1 inline-flex min-h-[44px] items-center font-medium text-burgundy">{order.international.arrival.phone}</a>}
                {order.international.arrival.note && <p className="whitespace-pre-line text-ink/70">{order.international.arrival.note}</p>}
              </div>
            ) : ['collecting', 'handed_over', 'in_transit'].includes(order.international.status) && (
              <p className="mt-4 border-t border-line pt-3 text-sm text-ink/60">{order.international.maxDays > 0 ? `Délai estimé après l’expédition : ${order.international.minDays} à ${order.international.maxDays} jours. ` : ''}{order.full ? 'L’adresse de retrait s’affichera ici à l’arrivée du colis.' : 'L’adresse de retrait s’affichera sur votre lien de suivi.'}</p>
            )}
          </section>
        )}
        {live && deliveries.length > 0 && (
          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-1.5 text-sm font-semibold text-ink"><Truck size={15} className="text-burgundy" aria-hidden="true" /> Livraison Ezial</h2>
            <DeliveryTimeline status={step} />
            {(order.neighborhood || order.deliverySlot) && (
              <p className="mt-4 flex items-start gap-1.5 border-t border-line pt-3 text-sm text-ink/60"><MapPin size={15} className="mt-0.5 flex-shrink-0 text-ink/40" aria-hidden="true" />
                <span>{[order.neighborhood, order.deliveryDate ? formatDeliveryWish(order.deliveryDate, order.deliverySlot ?? undefined) : 'dès que possible'].filter(Boolean).join(' · ')}</span></p>
            )}
          </section>
        )}
        {live && shops.filter((s) => s.type === 'pickup').map((s) => (
          <section key={s.name} className="card p-5">
            <h2 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-ink"><Store size={15} className="text-burgundy" aria-hidden="true" /> Retrait : {s.name}</h2>
            {s.address && <p className="mb-4 text-sm text-ink/55">{s.address}</p>}
            <PickupTimeline status={toPickupStepStatus(s.status)} />
            {s.pickupCode && toPickupStepStatus(s.status) === 'ready_for_pickup' && <p className="mt-3 text-center font-mono text-3xl font-bold tracking-[0.3em] text-burgundy">{s.pickupCode}</p>}
          </section>
        ))}
        {live && !order.full && <p className="rounded-lg bg-cream/70 p-3 text-sm text-ink/65">Pour voir votre code de livraison ou de retrait, ouvrez votre lien de suivi ou le téléphone utilisé pour commander.</p>}
        <section className="card p-5">
          <h2 className="mb-3 text-sm font-semibold text-ink">Articles</h2>
          <ul className="space-y-3">
            {order.items.map((i, k) => {
              const p = catalogProducts.find((c) => c.id === i.productId);
              return (
                <li key={k} className="flex gap-3">
                  <SmartImage src={productPhoto(p, i.options) || `${import.meta.env.BASE_URL}ezial-fallback.webp`} alt="" className="h-14 w-11 flex-shrink-0 rounded object-cover" />
                  <div className="min-w-0 flex-1 text-sm"><p className="line-clamp-2 font-medium text-ink">{i.name}</p>
                    <p className="text-xs text-ink/50">{[...Object.values(i.options), `Quantité : ${i.quantity}`].join(' · ')}</p></div>
                  {!order.offered && <span className="flex-shrink-0 text-sm font-medium text-ink">{formatFCFA(i.total)}</span>}
                </li>
              );
            })}
          </ul>
          <p className="mt-4 flex justify-between border-t border-line pt-3 text-sm font-semibold text-ink"><span>{order.offered ? 'Offert par Ezial' : 'Total, livraison comprise'}</span>{!order.offered && <span>{formatFCFA(order.total)}</span>}</p>
        </section>
        {link && !cancelled && <section className="card px-5 py-2" aria-label="Lien de suivi"><SaveTrackingLink link={link} /></section>}
      </div>
    </div>
  );
}

/** Lien privé reçu par WhatsApp ou par e-mail : /suivi/EZI-…?cle=… ; relu toutes les 30 s tant que la page est visible. */
export function TrackOrderByKey({ orderNumber, trackingKey, fallback, thanks }: { orderNumber: string; trackingKey: string; fallback: React.ReactNode; thanks?: boolean }) {
  const [result, setResult] = useState<TrackResult | null>(null);
  // Paiement attendu : relecture toutes les 4 s, et remerciement quand il est confirmé sous ses yeux.
  const waiting = result !== null && typeof result === 'object' && result.order.paymentRequired && result.order.paymentStatus === 'pending' && result.order.status !== 'cancelled';
  const [wasWaiting, setWasWaiting] = useState(false);
  useEffect(() => { if (waiting) setWasWaiting(true); }, [waiting]);
  useEffect(() => {
    let cancelled = false;
    const load = () => void trackOrder(orderNumber, { key: trackingKey }).then((r) => {
      if (!cancelled) setResult((prev) => (r === 'error' && prev && typeof prev === 'object' ? prev : r));
    });
    load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, waiting ? 4000 : REFRESH_MS);
    const onBack = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('pageshow', onBack);
    return () => { cancelled = true; window.clearInterval(t); document.removeEventListener('visibilitychange', onBack); window.removeEventListener('pageshow', onBack); };
  }, [orderNumber, trackingKey, waiting]);
  // Juste après le paiement, dans un navigateur qui n'a pas la commande (Instagram -> Wave -> Safari) : l'achat est compté ici.
  // Même identifiant que sur la page de commande : Google et Meta ne le comptent qu'une fois.
  const paid = (thanks || wasWaiting) && result !== null && typeof result === 'object' ? result.order : null;
  useEffect(() => {
    if (!paid || !isTrackablePurchase({ paymentStatus: paid.paymentStatus, orderStatus: paid.status, date: paid.createdAt }, Date.now())) return;
    const shipping = Math.max(0, paid.deliveryFee - paid.deliveryDiscount) + paid.urgentFee;
    trackOnce(`purchase:${paid.orderNumber}`, {
      type: 'purchase', transactionId: paid.orderNumber, shipping, value: Math.max(0, paid.total - shipping),
      items: paid.items.map((i) => ({ id: i.productId, name: i.name, quantity: i.quantity, price: i.total / i.quantity })),
    });
  }, [paid]);
  if (result === null) return <div className="container-pro flex justify-center py-24" role="status" aria-label="Chargement de la commande"><Loader2 size={28} className="animate-spin text-burgundy" aria-hidden="true" /></div>;
  return typeof result === 'object' ? <TrackedOrderView order={result.order} link={trackingLink(result.order.orderNumber, trackingKey)} thanks={thanks || wasWaiting} payKey={trackingKey} /> : <>{fallback}</>;
}

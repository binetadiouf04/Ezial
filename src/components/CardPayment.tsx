import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, CreditCard, Loader2, Lock, RefreshCw } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { formatFCFA } from '@/data/products';
import { canResumePayment, formatRemaining, paymentPhase } from '@/lib/orderPayment';
import { fetchOrderPaymentState } from '@/lib/supabaseOrangeMoney';
import { fetchOpenCardSession, startCardPayment, type CardSession } from '@/lib/supabaseCardPayment';

// Paiement d'une commande par carte bancaire (Visa / Mastercard) sur la page sécurisée Bictorys.
//   * Un bouton ouvre la page Bictorys (saisie de la carte et 3-D Secure chez Bictorys, jamais sur Ezial) ;
//     la personne revient sur Ezial par l'adresse de retour.
//   * La page relit l'état réel de la commande toutes les 5 s et dès le retour ; elle n'affiche « payé »
//     que lorsque la base l'a confirmé (webhook Bictorys + vérification du statut).
// autoOpen : la personne vient de toucher « Payer » ; la page Bictorys s'ouvre directement (une seule fois).
export default function CardPayment({ order, autoStart = false, autoOpen = false }: { order: Order; autoStart?: boolean; autoOpen?: boolean }) {
  const { patchOrder, navigate } = useApp();
  const [now, setNow] = useState(() => Date.now());
  const [session, setSession] = useState<CardSession | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const started = useRef(false);
  const opened = useRef(false);
  const mounted = useRef(true);
  const orderId = order.supabaseOrderId;
  const phase = paymentPhase(order, now);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (!orderId) return;
    const state = await fetchOrderPaymentState(orderId);
    if (state) patchOrder(order.id, state);
  }, [orderId, order.id, patchOrder]);

  useEffect(() => {
    if (phase !== 'awaiting' && phase !== 'verifying') return;
    const t = window.setInterval(() => { void refresh(); }, phase === 'awaiting' ? 5000 : 15000);
    const onBack = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    window.addEventListener('pageshow', onBack);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
      window.removeEventListener('pageshow', onBack);
    };
  }, [phase, refresh]);

  const start = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError('');
    const res = await startCardPayment(orderId);
    setLoading(false);
    if ('error' in res) {
      setError(res.error);
      void refresh();
      return;
    }
    setSession(res.session);
  }, [orderId, refresh]);

  const awaiting = phase === 'awaiting';
  useEffect(() => {
    if (!orderId || !awaiting || started.current) return;
    started.current = true;
    void (async () => {
      const existing = await fetchOpenCardSession(orderId);
      if (!mounted.current) return;
      if (existing) setSession(existing);
      else if (autoStart) await start();
    })();
  }, [orderId, awaiting, autoStart, start]);

  useEffect(() => {
    if (!autoOpen || !session) return;
    const key = `ezial-carte-ouvert-${session.transactionId}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, '1');
    } catch { /* stockage indisponible : une seule ouverture grâce au verrou du composant */ }
    if (opened.current) return;
    opened.current = true;
    window.location.assign(session.url);
  }, [autoOpen, session]);

  const checkNow = async () => {
    setChecking(true);
    await refresh();
    setChecking(false);
  };

  if (!orderId || phase === 'offline' || phase === 'paid') return null;

  if (phase === 'cancelled') {
    return (
      <div className="card mb-5 flex items-start gap-3 p-5" role="status">
        <AlertTriangle size={20} className="mt-0.5 flex-shrink-0 text-red-700" />
        <div>
          <p className="text-sm font-semibold text-ink">Commande annulée : paiement non reçu</p>
          <p className="mt-0.5 text-sm text-ink/60">Le paiement par carte n’a pas été reçu dans le délai. Les articles ont été remis en vente.</p>
          <p className="mt-2 text-sm text-ink/60">Un montant a été débité ? <button type="button" onClick={() => navigate('/info/contact')} className="font-medium text-burgundy hover:underline">Contactez-nous</button> : nous vérifions avec Bictorys.</p>
        </div>
      </div>
    );
  }

  if (phase === 'verifying') {
    return (
      <div className="card mb-5 p-5" role="status" aria-live="polite">
        <p className="flex items-center gap-2 text-sm font-semibold text-ink"><Loader2 size={16} className="animate-spin text-burgundy" /> Vérification du paiement par carte</p>
        <p className="mt-1.5 text-sm text-ink/60">Le délai de paiement est passé. Si vous avez payé, votre commande sera confirmée automatiquement dès que Bictorys nous l’aura confirmé. Sinon, elle sera annulée et vous en serez informé.</p>
        <button type="button" onClick={() => void checkNow()} disabled={checking} className="btn-outline mt-4 w-full gap-2">
          {checking ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Actualiser
        </button>
      </div>
    );
  }

  const remaining = order.paymentDeadline ? Date.parse(order.paymentDeadline) - now : 0;
  const resumable = canResumePayment(order, now);

  return (
    <section className="card mb-5 p-5" aria-labelledby="card-pay-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="card-pay-title" className="flex items-center gap-2 text-base font-semibold text-ink"><CreditCard size={18} strokeWidth={1.5} className="text-burgundy" aria-hidden="true" /> Payer par carte bancaire</h2>
        <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800" aria-label={`Temps restant pour payer : ${formatRemaining(remaining)}`}>
          <Clock size={12} /> {formatRemaining(remaining)}
        </span>
      </div>
      <p className="mt-1 text-2xl font-semibold text-ink">{formatFCFA(order.total)}</p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-ink/55"><Lock size={12} aria-hidden="true" /> Visa ou Mastercard, sur la page sécurisée de notre partenaire Bictorys. Ezial ne voit jamais votre carte.</p>

      {error && <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-red-50 p-3 text-sm text-red-700"><AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}

      {!session && (
        <div className="mt-4">
          {resumable ? (
            <button type="button" onClick={() => void start()} disabled={loading} className="btn-primary w-full gap-2">
              {loading ? <><Loader2 size={16} className="animate-spin" /> Un instant…</> : 'Payer par carte'}
            </button>
          ) : (
            <p className="text-sm text-ink/60">Le délai de paiement est presque terminé : il n’est plus possible de payer cette commande.</p>
          )}
        </div>
      )}

      {session && (
        <div className="mt-4 space-y-3">
          <a href={session.url} className="btn-primary w-full" rel="noopener">Ouvrir la page de paiement</a>
          <p className="flex items-center justify-center gap-2 text-center text-sm text-ink/60" aria-live="polite">
            <Loader2 size={14} className="animate-spin text-burgundy" /> En attente de votre paiement…
          </p>
        </div>
      )}
    </section>
  );
}

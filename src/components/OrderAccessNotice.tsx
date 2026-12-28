import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { staffSpaceOrigin } from '@/lib/staffSpace';
import CustomerAuthPanel from '@/components/CustomerAuthPanel';
import { TrackOrderForm, TrackedOrderView } from '@/components/guest/TrackOrder';
import type { TrackedOrder } from '@/lib/guestCheckoutCore';

const MAX_WAIT_MS = 12_000;

/**
 * Page d'une commande ouverte par le QR code de l'étiquette ou par un lien d'e-mail, quand la commande n'est pas
 * (encore) affichable : session en cours de lecture, visiteur non connecté, ou commande d'un autre compte.
 * Ne dit jamais si la commande existe : il faut le téléphone de la commande (track_order) ou le bon compte.
 */
export default function OrderAccessNotice({ orderId }: { orderId: string }) {
  const { customerUser, authLoading, ordersLoaded, navigate } = useApp();
  const [waited, setWaited] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [found, setFound] = useState<TrackedOrder | null>(null);
  const loading = authLoading || (!!customerUser && !ordersLoaded);
  useEffect(() => {
    setWaited(false);
    if (!loading) return;
    const t = window.setTimeout(() => setWaited(true), MAX_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [loading]);

  let number = orderId;
  try { number = decodeURIComponent(orderId); } catch { /* adresse mal formée : affichée telle quelle */ }
  number = number.slice(0, 40);

  if (loading && !waited) {
    return (
      <div className="container-pro flex justify-center py-24" role="status" aria-label="Chargement de la commande">
        <Loader2 size={28} className="animate-spin text-burgundy" aria-hidden="true" />
      </div>
    );
  }

  if (found) return <TrackedOrderView order={found} />;

  if (!customerUser || customerUser.isGuest) {
    return (
      <div className="container-pro max-w-md py-8">
        <div className="mb-5 text-center">
          <h1 className="font-display text-2xl font-semibold text-ink">Suivre ma commande</h1>
          <p className="mt-1 font-mono text-sm text-ink/55">{number}</p>
        </div>
        {showLogin ? (
          <CustomerAuthPanel subtitle="Connectez-vous avec le compte utilisé pour la commande." resumeRouteAfterConfirmation={`/suivi/${encodeURIComponent(number)}`} />
        ) : (
          <TrackOrderForm orderNumber={number} onFound={setFound} />
        )}
        <button type="button" onClick={() => setShowLogin((v) => !v)} className="mt-4 w-full text-center text-sm font-medium text-burgundy hover:underline">{showLogin ? 'Suivre avec mon téléphone' : 'J’ai un compte : me connecter'}</button>
        <p className="mt-6 text-center text-sm text-ink/60">
          Vous livrez ce colis ?{' '}
          <a href={`${staffSpaceOrigin('driver')}/pro?driver_order=${encodeURIComponent(number)}`} className="font-medium text-burgundy hover:underline">Ouvrir Ezial Livreur</a>
        </p>
      </div>
    );
  }

  // Connectée, mais commande d'un autre compte ou passée sans compte : le téléphone de la commande suffit.
  return (
    <div className="container-pro max-w-md py-8">
      <div className="mb-5 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">Suivre ma commande</h1>
        <p className="mt-1 font-mono text-sm text-ink/55">{number}</p>
        <p className="mt-2 text-sm text-ink/60">Cette commande n’est pas dans votre compte. Entrez le téléphone donné à la commande.</p>
      </div>
      <TrackOrderForm orderNumber={number} onFound={setFound} />
      <button type="button" onClick={() => navigate('/profil')} className="mt-4 w-full text-center text-sm font-medium text-burgundy hover:underline">Voir les commandes de mon compte</button>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useApp } from '@/store/AppContext';
import MobileBuyBar from '@/components/MobileBuyBar';
import CustomerAuthPanel from '@/components/CustomerAuthPanel';
import { availabilityMessage, NOTIFY_ME_LABEL, ALERT_ON_LABEL } from '@/lib/productAvailabilityCore';
import { fetchMyAvailabilityAlert, subscribeAvailabilityAlert, rememberPendingAlert, takePendingAlert } from '@/lib/supabaseProductAvailability';
import { Bell, BellRing, Loader2 } from 'lucide-react';

// Remplace « Ajouter au panier » tant que le stock propre d'Ezial n'est pas
// disponible : date (heure de Dakar) + « Me prévenir quand il est disponible ».
// Aucune commande ni paiement : seule une alerte est enregistrée, et une seule
// notification est envoyée le jour où le produit est réellement disponible.
export default function AvailabilityNotice({ productId, availableFrom, productUrl }: { productId: string; availableFrom: string; productUrl: string }) {
  const { customerUser } = useApp();
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showAuth, setShowAuth] = useState(false);

  const subscribe = async () => {
    setBusy(true);
    setError('');
    const result = await subscribeAvailabilityAlert(productId);
    setBusy(false);
    if (result.error) { setError(result.error); return; }
    setSubscribed(true);
  };

  useEffect(() => {
    setSubscribed(false);
    if (!customerUser) return;
    setShowAuth(false);
    let cancelled = false;
    // Demande faite avant la connexion : enregistrée dès que le client est connecté.
    if (takePendingAlert(productId)) { void subscribe(); return () => { cancelled = true; }; }
    void fetchMyAvailabilityAlert(productId).then((has) => { if (!cancelled && has) setSubscribed(true); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, customerUser?.id]);

  const handleClick = () => {
    if (subscribed || busy) return;
    if (!customerUser) { rememberPendingAlert(productId); setShowAuth(true); return; }
    void subscribe();
  };

  return (
    <>
      <MobileBuyBar>
        <div className="min-w-0 flex-1 space-y-2" data-testid="availability-notice">
          <p className="text-sm font-medium text-burgundy">{availabilityMessage(availableFrom)}</p>
          <button
            type="button"
            onClick={handleClick}
            disabled={busy}
            aria-pressed={subscribed}
            className={`${subscribed ? 'btn-shop-line' : 'btn-shop'} w-full whitespace-nowrap !px-3 !text-sm sm:!text-[15px]`}
          >
            {busy ? <Loader2 size={17} className="animate-spin" aria-hidden="true" />
              : subscribed ? <><BellRing size={17} aria-hidden="true" /> {ALERT_ON_LABEL}</>
              : <><Bell size={17} aria-hidden="true" /> {NOTIFY_ME_LABEL}</>}
          </button>
          {error && <p role="alert" className="text-sm text-burgundy">{error}</p>}
        </div>
      </MobileBuyBar>
      {showAuth && !customerUser && (
        <div className="rounded-lg border border-ink/10 p-4">
          <CustomerAuthPanel
            initialView="login"
            subtitle="Connectez-vous pour être prévenu dès qu’il est disponible."
            resumeRouteAfterConfirmation={productUrl}
          />
        </div>
      )}
    </>
  );
}

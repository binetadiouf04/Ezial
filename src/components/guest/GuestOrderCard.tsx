import { useEffect, useState } from 'react';
import { Bell, Check, Loader2, UserPlus } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { fetchTrackingLink } from '@/lib/guestCheckout';
import { getPushSupportStatus, isDeviceRegisteredForUser, subscribeToPush } from '@/lib/supabasePush';
import SaveTrackingLink from './SaveTrackingLink';

const row = 'flex min-h-[44px] w-full items-center gap-2 text-left text-sm text-ink/75 hover:text-burgundy';

/**
 * Commande passée sans compte : la page reste la même que pour tout le monde, avec seulement ces quelques
 * lignes tout en bas (copier le lien, être prévenue, créer un compte). Demande de la personne, 28 déc. 2026.
 */
export function GuestOrderLinks({ order }: { order: Order }) {
  const { customerUser, navigate } = useApp();
  const isGuest = customerUser?.isGuest === true;
  const userId = customerUser?.id;
  const [link, setLink] = useState<string | null>(null);
  const [push, setPush] = useState<'hidden' | 'offer' | 'loading' | 'on'>('hidden');
  const [pushError, setPushError] = useState('');

  useEffect(() => {
    if (!isGuest || !order.supabaseOrderId) return;
    let cancelled = false;
    void fetchTrackingLink(order.supabaseOrderId, order.id).then((l) => { if (!cancelled) setLink(l); });
    void (async () => {
      const status = getPushSupportStatus();
      const offer = status === 'default' || (status === 'granted' && !(await isDeviceRegisteredForUser()));
      if (!cancelled && offer) setPush('offer');
    })();
    return () => { cancelled = true; };
  }, [isGuest, order.supabaseOrderId, order.id]);

  if (!isGuest || !userId) return null;

  const enablePush = async () => {
    setPushError(''); setPush('loading');
    const r = await subscribeToPush(userId);
    if (r.error) { setPushError(r.error); setPush('offer'); } else setPush('on');
  };

  return (
    <section data-testid="guest-order-card" className="card px-5 py-2" aria-label="Commande sans compte">
      <div className="divide-y divide-line">
        {link && <SaveTrackingLink link={link} />}
        {push !== 'hidden' && (
          <div>
            {push === 'on' ? (
              <p className={row}><Check size={15} className="text-green-700" aria-hidden="true" /> Alertes activées sur ce téléphone</p>
            ) : (
              <button type="button" onClick={() => void enablePush()} disabled={push === 'loading'} className={row}>
                {push === 'loading' ? <Loader2 size={15} className="animate-spin" /> : <Bell size={15} className="text-ink/40" aria-hidden="true" />} Me prévenir quand le livreur est en route
              </button>
            )}
            {pushError && <p className="pb-2.5 text-xs text-burgundy">{pushError}</p>}
          </div>
        )}
        <button type="button" onClick={() => navigate('/profil?creer=1')} className={row}>
          <UserPlus size={15} className="text-ink/40" aria-hidden="true" /> Créer un compte
        </button>
      </div>
    </section>
  );
}

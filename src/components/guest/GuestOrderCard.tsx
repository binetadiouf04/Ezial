import { useEffect, useState } from 'react';
import { Bell, Check, Loader2, UserPlus } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { fetchTrackingLink } from '@/lib/guestCheckout';
import { getPushSupportStatus, isDeviceRegisteredForUser, subscribeToPush } from '@/lib/supabasePush';
import GuestAccountForm from './GuestAccountForm';
import SaveTrackingLink from './SaveTrackingLink';

/** Commande payée sans compte : copier le lien de suivi, activer les alertes. */
export function GuestTrackingCard({ order }: { order: Order }) {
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
      <section data-testid="guest-order-card" className="rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-6" aria-labelledby="invitee-suivi">
        <h2 id="invitee-suivi" className="font-display text-xl font-semibold text-ink">Retrouver ma commande</h2>
        <p className="mt-1 text-sm text-ink/65">Vous n’avez pas de compte ? Copiez le lien pour revoir votre commande quand vous voulez.</p>
        <div className="mt-4">
          {link ? <SaveTrackingLink link={link} />
            : <button type="button" onClick={() => navigate('/profil')} className="btn-outline w-full">Mes commandes sur cet appareil</button>}
        </div>
        {push !== 'hidden' && (
          <div className="mt-4 border-t border-line pt-4">
            {push === 'on' ? (
              <p className="flex items-center gap-2 text-sm font-medium text-green-700"><Check size={16} aria-hidden="true" /> Alertes activées sur ce téléphone.</p>
            ) : (
              <button type="button" onClick={() => void enablePush()} disabled={push === 'loading'} className="flex min-h-[44px] w-full items-center gap-2 text-left text-sm font-medium text-burgundy">
                {push === 'loading' ? <Loader2 size={17} className="animate-spin" /> : <Bell size={17} aria-hidden="true" />} Me prévenir quand le livreur est en route
              </button>
            )}
            {pushError && <p className="mt-1 text-xs text-burgundy">{pushError}</p>}
          </div>
        )}
      </section>
  );
}

/** Tout en bas de la page : créer un compte (facultatif), avec la commande, le panier et les favoris de cet appareil. */
export function GuestAccountCard({ order }: { order: Order }) {
  const { customerUser, navigate } = useApp();
  if (!customerUser?.isGuest) return null;
  return (
      <section className="rounded-2xl border border-line bg-cream/60 p-5 sm:p-6" aria-labelledby="invitee-compte">
        <h2 id="invitee-compte" className="flex items-center gap-2 font-display text-xl font-semibold text-ink"><UserPlus size={19} strokeWidth={1.5} className="text-burgundy" aria-hidden="true" /> Créer un compte</h2>
        <p className="mb-4 mt-1 text-sm text-ink/65">Un e-mail et un mot de passe suffisent. Vos commandes, vos favoris et votre panier y seront, et vous pourrez utiliser les codes promo.</p>
        <GuestAccountForm email={order.customer.email ?? ''} onLogin={() => navigate('/profil?connexion=1')} />
      </section>
  );
}

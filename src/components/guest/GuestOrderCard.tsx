import { useEffect, useState } from 'react';
import { Bell, Check, Copy, Loader2, MessageCircle, UserPlus } from 'lucide-react';
import { useApp, type Order } from '@/store/AppContext';
import { fetchTrackingLink } from '@/lib/guestCheckout';
import { whatsappSaveLink } from '@/lib/guestCheckoutCore';
import { getPushSupportStatus, isDeviceRegisteredForUser, subscribeToPush } from '@/lib/supabasePush';
import GuestAccountForm from './GuestAccountForm';

/** Après une commande payée sans compte : garder le lien de suivi, activer les alertes, puis (facultatif) créer un compte. */
export default function GuestOrderCard({ order }: { order: Order }) {
  const { customerUser, navigate } = useApp();
  const isGuest = customerUser?.isGuest === true;
  const userId = customerUser?.id;
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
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

  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { window.prompt('Copiez votre lien de suivi :', link); }
  };
  const enablePush = async () => {
    setPushError(''); setPush('loading');
    const r = await subscribeToPush(userId);
    if (r.error) { setPushError(r.error); setPush('offer'); } else setPush('on');
  };

  return (
    <div className="space-y-4" data-testid="guest-order-card">
      <section className="rounded-2xl border border-line bg-white p-5 shadow-sm sm:p-6" aria-labelledby="invitee-suivi">
        <h2 id="invitee-suivi" className="font-display text-xl font-semibold text-ink">Retrouver ma commande</h2>
        <p className="mt-1 text-sm text-ink/65">Gardez votre lien de suivi : il s’ouvre sur tous les téléphones, sans compte.</p>
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          {link ? (
            <>
              <a href={whatsappSaveLink(order.id, link)} target="_blank" rel="noopener noreferrer" className="btn-primary flex-1 gap-2"><MessageCircle size={17} aria-hidden="true" /> Garder sur WhatsApp</a>
              <button type="button" onClick={() => void copy()} className="btn-outline flex-1 gap-2">{copied ? <><Check size={16} /> Lien copié</> : <><Copy size={16} aria-hidden="true" /> Copier le lien</>}</button>
            </>
          ) : (
            <button type="button" onClick={() => navigate('/profil')} className="btn-outline flex-1">Mes commandes sur cet appareil</button>
          )}
        </div>
        <p className="mt-3 text-xs text-ink/55">Ce lien montre votre code de livraison : ne l’envoyez qu’à une personne de confiance.</p>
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

      <section className="rounded-2xl border border-line bg-cream/60 p-5 sm:p-6" aria-labelledby="invitee-compte">
        <h2 id="invitee-compte" className="flex items-center gap-2 font-display text-xl font-semibold text-ink"><UserPlus size={19} strokeWidth={1.5} className="text-burgundy" aria-hidden="true" /> Garder tout au même endroit</h2>
        <p className="mb-4 mt-1 text-sm text-ink/65">Un e-mail et un mot de passe suffisent. Cette commande, vos favoris et votre panier vous suivent sur tous vos appareils, et vous pouvez utiliser les codes promo.</p>
        <GuestAccountForm email={order.customer.email ?? ''} onLogin={() => navigate('/profil?connexion=1')} />
      </section>
    </div>
  );
}

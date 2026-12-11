import { useState } from 'react';
import { usePro } from '../../ProContext';
import { formatDate } from '../../data';
import { activateSellerTrial } from '@/lib/supabaseSellerSubscription';
import { PLUS_CARD_ITEMS, TRIAL_DAYS, FREE_PRODUCT_LIMIT, FREE_COMMISSION_PERCENT } from '@/data/subscriptionPlans';
import { ArrowLeft, Check, Crown, Loader2, AlertCircle, Smartphone, Calendar, ShieldCheck } from 'lucide-react';

export default function SellerTrialActivation({ onActivated }: { onActivated?: () => void } = {}) {
  const { sellerSupabaseShopId, navigate } = usePro();
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState('');
  const [trialEnd, setTrialEnd] = useState<string | null>(null);

  const handleActivate = async () => {
    if (!sellerSupabaseShopId) return;
    setActivating(true);
    setError('');
    const result = await activateSellerTrial(sellerSupabaseShopId);
    setActivating(false);
    if (result.error) { setError(result.error); return; }
    if (result.alreadyUsed) { setError('Essai déjà utilisé pour cette boutique.'); return; }
    setTrialEnd(result.trialEnd ?? null);
    // activate_seller_trial() also records plan_chosen=true server-side —
    // this just keeps SellerLayout's own gate in sync immediately, instead
    // of it re-blocking "/seller" with a stale planChosen=false until the
    // next full reload.
    onActivated?.();
  };

  if (trialEnd) {
    return (
      <div className="mx-auto max-w-md space-y-5 py-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-700"><Check size={26} /></div>
        <div>
          <h1 className="font-display text-xl font-semibold text-ink">Essai Ezial Plus activé !</h1>
          <p className="mt-1.5 text-sm text-ink/60">Actif jusqu'au <strong>{formatDate(trialEnd)}</strong>.</p>
        </div>
        <button onClick={() => navigate('/seller')} className="btn-primary w-full">Tableau de bord</button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-6 py-2">
      <button onClick={() => navigate('/seller/abonnement')} className="flex items-center gap-1.5 text-sm text-ink/50 hover:text-ink">
        <ArrowLeft size={16} /> Retour
      </button>

      <div className="text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-burgundy/10 text-burgundy"><Crown size={26} /></div>
        <h1 className="mt-4 font-display text-xl font-semibold text-ink">Essayez Ezial Plus gratuitement</h1>
        <p className="mt-1.5 text-sm text-ink/60">{TRIAL_DAYS} jours, sans paiement.</p>
      </div>

      <div className="card p-5">
        <p className="text-sm font-semibold text-ink mb-4">Inclus</p>
        <ul className="space-y-2.5">
          {PLUS_CARD_ITEMS.map((item) => (
            <li key={item.id} className="flex items-start gap-2.5 text-sm leading-snug">
              <span className="mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full bg-burgundy/10 text-burgundy">
                <Check size={11} strokeWidth={3} aria-hidden="true" />
              </span>
              <span className="text-ink/60">
                {item.before}
                <strong className="font-semibold text-ink">{item.strong}</strong>
                {item.after}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="card p-5 space-y-3">
        <div className="flex items-start gap-2.5 text-sm text-ink/70">
          <ShieldCheck size={15} className="mt-0.5 flex-shrink-0 text-ink/40" />
          <span>Aucun paiement ni numéro demandé.</span>
        </div>
        <div className="flex items-start gap-2.5 text-sm text-ink/70">
          <Calendar size={15} className="mt-0.5 flex-shrink-0 text-ink/40" />
          <span>Actif dès l’activation.</span>
        </div>
        <div className="flex items-start gap-2.5 text-sm text-ink/70">
          <Smartphone size={15} className="mt-0.5 flex-shrink-0 text-ink/40" />
          <span>Un seul essai par boutique.</span>
        </div>
      </div>

      <p className="text-xs text-ink/50 text-center">
        Ensuite, sans abonnement : forfait Free ({FREE_PRODUCT_LIMIT} produits, commission {FREE_COMMISSION_PERCENT} %), données conservées.
      </p>

      {error && <p className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" /> {error}</p>}

      <button onClick={() => void handleActivate()} disabled={activating} className="btn-primary w-full flex items-center justify-center gap-1.5">
        {activating ? <Loader2 size={16} className="animate-spin" /> : null}
        Activer mes 30 jours gratuits
      </button>
    </div>
  );
}

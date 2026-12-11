import { Check, Gift } from 'lucide-react';
import { formatDate } from '../data';
import type { SellerGiftInfo } from '@/lib/supabaseSellerSubscription';
import {
  PLUS_PLAN_NAME, PREMIUM_PRODUCT_LIMIT, PREMIUM_COMMISSION_PERCENT, FREE_PRODUCT_LIMIT, FREE_COMMISSION_PERCENT,
} from '@/data/subscriptionPlans';

// Bandeau « accès Ezial Plus offert » (premium_grants) affiché sur l'accueil
// vendeur et sur « Mon abonnement ». Aucun paiement n'est demandé pendant un
// don ; le vendeur ne peut ni le prolonger ni l'annuler.

const EXPIRY_WARNING_DAYS = 7;

function giftDaysLabel(days: number): string {
  return `${days} jour${days > 1 ? 's' : ''}`;
}

export default function GiftAccessNotice({ gift, subscriptionTakesOver = false }: {
  gift: SellerGiftInfo;
  // Vrai quand un abonnement payant est déjà enregistré après la fin du don :
  // la note « repasse à Ezial Free » ne s'applique alors pas.
  subscriptionTakesOver?: boolean;
}) {
  const endDate = formatDate(gift.endsAt);
  const expiresSoon = gift.daysRemaining <= EXPIRY_WARNING_DAYS;

  return (
    <div className="rounded-xl border border-burgundy/15 bg-burgundy/5 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <Gift size={20} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
        <p className="min-w-0 text-sm font-semibold leading-snug text-ink">
          {PLUS_PLAN_NAME} offert jusqu’au {endDate}.
        </p>
      </div>

      {expiresSoon && !subscriptionTakesOver && (
        <p className="mt-3 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Fin dans {giftDaysLabel(gift.daysRemaining)}.
        </p>
      )}

      <ul className="mt-3 space-y-1.5">
        {[
          `${giftDaysLabel(gift.daysRemaining)} restant${gift.daysRemaining > 1 ? 's' : ''}`,
          `${PREMIUM_PRODUCT_LIMIT} produits max`,
          `Commission ${PREMIUM_COMMISSION_PERCENT} %`,
        ].map((line) => (
          <li key={line} className="flex items-start gap-2 text-sm leading-snug text-ink/70">
            <Check size={14} strokeWidth={3} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
            <span className="min-w-0">{line}</span>
          </li>
        ))}
      </ul>

      <p className="mt-3 text-xs leading-relaxed text-ink/55">
        Offert par Ezial, sans paiement.{' '}
        {subscriptionTakesOver
          ? 'Ensuite, votre abonnement prend le relais. Vos produits restent.'
          : `Ensuite : Ezial Free (${FREE_PRODUCT_LIMIT} produits, ${FREE_COMMISSION_PERCENT} %) sans prélèvement, sauf abonnement. Vos produits restent.`}
      </p>
    </div>
  );
}

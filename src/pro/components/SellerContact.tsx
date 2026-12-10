import { MessageCircle, Phone, Mail } from 'lucide-react';
import { whatsappLink, telLink, mailtoLink, PAYOUT_STATE_LABEL, PAYOUT_MISSING_MESSAGE, type PayoutState } from '@/lib/sellerContactCore';

const BADGE_STYLES: Record<PayoutState, string> = {
  ok: 'bg-green-50 text-green-700',
  pending: 'bg-amber-50 text-amber-700',
  missing: 'bg-burgundy/5 text-burgundy',
};

export function PayoutBadge({ state }: { state: PayoutState }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${BADGE_STYLES[state]}`}>
      {PAYOUT_STATE_LABEL[state]}
    </span>
  );
}

const BTN = 'inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 text-xs font-medium text-ink/70 hover:border-burgundy/40 hover:text-burgundy';

/** Boutons WhatsApp / Appeler / E-mail ; rien si aucune coordonnée utilisable. */
export function SellerContactButtons({ phone, email, payout }: { phone: string | null; email: string | null; payout: PayoutState | null }) {
  const wa = whatsappLink(phone, payout === 'missing' ? PAYOUT_MISSING_MESSAGE : undefined);
  const tel = telLink(phone);
  const mail = mailtoLink(email);
  if (!wa && !tel && !mail) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={BTN}><MessageCircle size={13} /> WhatsApp</a>}
      {tel && <a href={tel} className={BTN}><Phone size={13} /> Appeler</a>}
      {mail && <a href={mail} className={BTN}><Mail size={13} /> E-mail</a>}
    </div>
  );
}

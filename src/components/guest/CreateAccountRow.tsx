import { ChevronRight, UserPlus } from 'lucide-react';
import { GUEST_ACCOUNT_BENEFIT } from '@/lib/guestCheckoutCore';

/** Ligne « Créer un compte » montrée sans compte : l'intérêt en une phrase, rien de plus. */
export default function CreateAccountRow({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex min-h-[44px] w-full items-center gap-2 py-2.5 text-left hover:text-burgundy">
      <UserPlus size={15} className="flex-shrink-0 text-burgundy" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-burgundy">Créer un compte</span>
        <span className="block text-xs text-ink/55">{GUEST_ACCOUNT_BENEFIT}</span>
      </span>
      <ChevronRight size={15} className="flex-shrink-0 text-ink/30" aria-hidden="true" />
    </button>
  );
}

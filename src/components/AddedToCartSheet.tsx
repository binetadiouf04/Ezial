import { useEffect } from 'react';
import { Check, X } from 'lucide-react';
import { useApp, type Product } from '@/store/AppContext';
import { useGuestCheckout } from '@/lib/guestCheckout';
import { formatFCFA } from '@/data/products';
import SmartImage from '@/components/SmartImage';

const HIDE_AFTER_MS = 9000;

/**
 * Juste après « Ajouter au panier » (demande de la propriétaire, 28 déc. 2026) : la suite doit paraître évidente.
 * Un seul bouton principal, et « sans compte » écrit noir sur blanc quand c'est possible. Se ferme seule.
 */
export default function AddedToCartSheet({ product, total, detail, onClose }: { product: Product; total: number; detail: string; onClose: () => void }) {
  const { navigate, customerUser, cartCount } = useApp();
  const guest = useGuestCheckout(!customerUser);
  useEffect(() => {
    const t = window.setTimeout(onClose, HIDE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [onClose]);

  return (
    <div
      role="status"
      data-testid="added-to-cart"
      className="fade-in fixed inset-x-0 bottom-0 z-[65] rounded-t-2xl border-t border-line bg-white px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_32px_-16px_rgba(23,23,23,0.45)] sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[380px] sm:rounded-2xl sm:border sm:pb-4"
    >
      <button type="button" onClick={onClose} aria-label="Fermer" className="absolute right-2 top-2 flex h-10 w-10 items-center justify-center rounded-full text-ink/45 hover:text-ink"><X size={18} /></button>
      <div className="flex items-center gap-3 pr-9">
        <SmartImage src={product.thumbnailUrl || product.images[0]} alt="" className="h-16 w-[52px] flex-shrink-0 rounded-md object-cover" />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-green-700"><Check size={16} strokeWidth={2.5} aria-hidden="true" /> Dans votre panier</p>
          <p className="truncate text-sm font-medium text-ink">{product.name}</p>
          <p className="truncate text-xs text-ink/55">{[detail, formatFCFA(total)].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <button type="button" onClick={() => navigate('/checkout')} className="btn-shop mt-4 w-full">Commander{cartCount > 1 ? ` (${cartCount} articles)` : ''}</button>
      {!customerUser && guest === 'open' && <p className="mt-2 text-center text-sm text-ink/65">Sans créer de compte : nom, téléphone, adresse, c’est tout.</p>}
      <button type="button" onClick={onClose} className="mt-1 min-h-[44px] w-full text-center text-sm font-medium text-ink/60 hover:text-ink">Continuer mes achats</button>
    </div>
  );
}

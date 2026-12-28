import { useState } from 'react';
import { TrackOrderForm, TrackedOrderView } from '@/components/guest/TrackOrder';
import type { TrackedOrder } from '@/lib/guestCheckoutCore';
import { useApp } from '@/store/AppContext';

/** /suivi : retrouver une commande avec son numéro et son téléphone, sans compte. */
export default function TrackOrderPage() {
  const { navigate } = useApp();
  const [found, setFound] = useState<TrackedOrder | null>(null);
  if (found) return <TrackedOrderView order={found} />;
  return (
    <div className="container-pro max-w-md py-8">
      <div className="mb-5 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">Suivre ma commande</h1>
        <p className="mt-1 text-sm text-ink/60">Votre numéro de commande et votre téléphone suffisent, même sans compte.</p>
      </div>
      <TrackOrderForm onFound={setFound} />
      <button type="button" onClick={() => navigate('/profil')} className="mt-4 w-full text-center text-sm font-medium text-burgundy hover:underline">J’ai un compte : voir mes commandes</button>
    </div>
  );
}

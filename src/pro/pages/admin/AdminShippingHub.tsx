import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { usePro } from '../../ProContext';
import AdminDeliveries from './AdminDeliveries';
import AdminDrivers from './AdminDrivers';
import AdminPickups from './AdminPickups';
import { fetchAdminInternational, type AdminOverview } from '@/lib/supabaseInternational';
import SettingsDestinations from './international/SettingsDestinations';
import { ErrorNote, Spinner } from './international/ui';

// Une seule entrée de menu « Livraison et expédition » avec cinq onglets : Livraisons, Pick up, Retrait GP, Livreurs, Destinations.
// Chaque onglet reprend tel quel l'écran existant (aucune règle ni donnée n'est modifiée).
export type ShippingHubTab = 'livraisons' | 'pickup' | 'gp' | 'livreurs' | 'destinations';

export const SHIPPING_HUB_ROUTE = '/admin/livraison-expedition';

const TABS: { id: ShippingHubTab; label: string; route: string }[] = [
  { id: 'livraisons', label: 'Livraisons', route: SHIPPING_HUB_ROUTE },
  { id: 'pickup', label: 'Pick up', route: `${SHIPPING_HUB_ROUTE}/pickup` },
  { id: 'gp', label: 'GP', route: `${SHIPPING_HUB_ROUTE}/gp` },
  { id: 'livreurs', label: 'Livreurs', route: `${SHIPPING_HUB_ROUTE}/livreurs` },
  { id: 'destinations', label: 'Destinations', route: `${SHIPPING_HUB_ROUTE}/destinations` },
];

const AdminInternational = lazy(() => import('./AdminInternational'));

function DestinationsTab() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const res = await fetchAdminInternational();
    if (!res.supported) { setError('Module International non installé (migration SQL manquante).'); return; }
    if (res.error) setError(res.error);
    else { setError(''); setOverview(res.overview ?? null); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!overview) return error ? <ErrorNote message={error} /> : <Spinner />;
  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">Destinations</h1>
        <p className="mt-0.5 text-xs text-ink/50">Villes, tarifs et points de retrait GP</p>
      </div>
      <SettingsDestinations overview={overview} reload={load} />
    </div>
  );
}

export default function AdminShippingHub({ tab }: { tab: ShippingHubTab }) {
  const { navigate } = usePro();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">Livraison et expédition</h1>
      </div>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => navigate(t.route)} className={`chip flex-shrink-0 ${tab === t.id ? 'chip-active' : ''}`}>{t.label}</button>
        ))}
      </div>
      {tab === 'livraisons' && <AdminDeliveries />}
      {tab === 'pickup' && <AdminPickups />}
      {tab === 'gp' && <Suspense fallback={<Spinner />}><AdminInternational /></Suspense>}
      {tab === 'livreurs' && <AdminDrivers />}
      {tab === 'destinations' && <DestinationsTab />}
    </div>
  );
}

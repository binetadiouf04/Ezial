import { usePro } from '../../ProContext';
import AdminSuppliers from './AdminSuppliers';
import AdminSupplierRequests from './AdminSupplierRequests';
import AdminSupplierPayouts from './AdminSupplierPayouts';
import AdminSupplierFinance from './AdminSupplierFinance';

// Une seule entrée de menu « Fournisseurs » avec quatre onglets : fiches, demandes, paiements, marge.
export type SupplierHubTab = 'fiches' | 'demandes' | 'versements' | 'marge';

const TABS: { id: SupplierHubTab; label: string; route: string }[] = [
  { id: 'fiches', label: 'Fournisseurs', route: '/admin/fournisseurs' },
  { id: 'demandes', label: 'Demandes', route: '/admin/fournisseurs/demandes' },
  { id: 'versements', label: 'Paiements', route: '/admin/fournisseurs/versements' },
  { id: 'marge', label: 'Marge', route: '/admin/fournisseurs/marge' },
];

export default function AdminSupplierHub({ tab }: { tab: SupplierHubTab }) {
  const { navigate } = usePro();
  return (
    <div className="space-y-5">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => navigate(t.route)} className={`chip flex-shrink-0 ${tab === t.id ? 'chip-active' : ''}`}>{t.label}</button>
        ))}
      </div>
      {tab === 'fiches' && <AdminSuppliers />}
      {tab === 'demandes' && <AdminSupplierRequests />}
      {tab === 'versements' && <AdminSupplierPayouts />}
      {tab === 'marge' && <AdminSupplierFinance />}
    </div>
  );
}

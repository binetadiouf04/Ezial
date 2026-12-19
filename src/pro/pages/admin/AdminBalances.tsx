import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { fetchProviderFlows, type ProviderFlow } from '@/lib/supabaseAdminProviderFlows';
import { formatFCFA } from '../../data';

// « Soldes » : pour chaque moyen (Orange Money, Wave), ce qui est entré, ce qui est sorti et ce qui reste à envoyer.
// C'est une estimation calculée depuis les données d'Ezial (encaissements confirmés, versements réussis), pas le solde
// réel des comptes : le solde exact est dans le portail Orange Money Pro et dans l'application Wave.

const LABEL: Record<ProviderFlow['provider'], string> = { orange_money: 'Orange Money', wave: 'Wave' };

function Row({ label, value, bold, minus }: { label: string; value: number; bold?: boolean; minus?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 text-sm ${bold ? 'font-semibold text-ink' : 'text-ink/70'}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap tabular-nums">{minus && value > 0 ? '− ' : ''}{formatFCFA(value)}</span>
    </div>
  );
}

function FlowCard({ f }: { f: ProviderFlow }) {
  const low = f.afterPending < 0;
  return (
    <section className="card p-4 sm:p-5" aria-label={LABEL[f.provider]}>
      <h2 className="font-display text-xl font-semibold text-ink">{LABEL[f.provider]}</h2>
      <div className="mt-3 divide-y divide-line">
        <div className="pb-2">
          <Row label={`Entré (${f.collectedCount} paiement${f.collectedCount > 1 ? 's' : ''})`} value={f.collected} bold />
          {f.collectedSubscriptions > 0 && <Row label="dont abonnements" value={f.collectedSubscriptions} />}
        </div>
        <div className="py-2">
          <Row label="Versé aux vendeurs" value={f.paidSellers} minus />
          <Row label="Versé aux fournisseurs" value={f.paidSuppliers} minus />
          <Row label="Versé aux livreurs" value={f.paidDrivers} minus />
          <Row label="Remboursé aux clients" value={f.refunds} minus />
          <Row label="Frais estimés à l’encaissement (1 %)" value={f.feesIn} minus />
          <Row label={f.provider === 'orange_money' ? 'Frais estimés aux versements (0,8 %)' : 'Frais aux versements (non estimés)'} value={f.feesOut} minus />
        </div>
        <div className="py-2"><Row label="Solde estimé" value={f.balanceEstimate} bold /></div>
        <div className="pt-2">
          <Row label="Versements en attente (vendeurs)" value={f.pendingSellers} />
          <Row label="Versements en attente (fournisseurs)" value={f.pendingSuppliers} />
          <Row label="Retraits en attente (livreurs)" value={f.pendingDrivers} />
          <Row label="Solde estimé après ces envois" value={f.afterPending} bold />
        </div>
      </div>
      {low && (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> Les envois en attente dépassent ce qui est entré par ce moyen : prévoyez d’alimenter ce compte.
        </p>
      )}
    </section>
  );
}

export default function AdminBalances() {
  const [flows, setFlows] = useState<ProviderFlow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const res = await fetchProviderFlows();
    if ('error' in res) setError(res.error); else setFlows(res.flows);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-ink/60">Estimation d’après les données d’Ezial. Le solde exact se lit dans le portail Orange Money Pro et dans l’application Wave.</p>
        <button type="button" onClick={() => void load()} className="flex-shrink-0 rounded-full border border-line p-2 text-ink/60 hover:bg-cream" aria-label="Actualiser"><RefreshCw size={16} /></button>
      </div>
      {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      {loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{flows.map((f) => <FlowCard key={f.provider} f={f} />)}</div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { fetchAdminIntlFinance, type AdminIntlFinance, type FinanceGroup } from '@/lib/supabaseInternational';
import { dateInputToIso, formatGrams, formatXof, lastDaysRange, sortGroupsByRevenue } from '@/lib/adminInternationalCore';
import { ErrorNote, Field, Spinner, Stat, inputSm } from './ui';

// Rentabilité d'Ezial International sur une période (commandes payées) : chiffres calculés par admin_intl_finance.

const PERIODS = [[7, '7 jours'], [30, '30 jours'], [90, '90 jours'], [365, '12 mois']] as const;

function GroupTable({ title, groups }: { title: string; groups: FinanceGroup[] }) {
  const rows = sortGroupsByRevenue(groups);
  return (
    <div className="card overflow-hidden">
      <h3 className="border-b border-line px-3 py-2 text-sm font-semibold text-ink">{title}</h3>
      {rows.length === 0 ? <p className="px-3 py-3 text-xs text-ink/45">Aucune donnée.</p> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-ink/45"><th className="px-3 py-1.5 font-medium">Nom</th><th className="px-3 py-1.5 text-right font-medium">Commandes</th><th className="px-3 py-1.5 text-right font-medium">Recettes d’expédition</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((g) => (
              <tr key={g.name}><td className="px-3 py-2 text-ink">{g.name}</td><td className="px-3 py-2 text-right text-ink/70">{g.orders}</td><td className="px-3 py-2 text-right font-medium text-ink">{formatXof(g.revenueXof)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function IntlFinance() {
  const [days, setDays] = useState<number | 'custom'>(30);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [finance, setFinance] = useState<AdminIntlFinance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    let range: { fromIso: string | null; toIso: string | null };
    if (days === 'custom') {
      const f = dateInputToIso(from); const t = dateInputToIso(to, true);
      if (!f || !t) { setError('Choisissez une date de début et une date de fin.'); return; }
      if (f > t) { setError('La date de début est après la date de fin.'); return; }
      range = { fromIso: f, toIso: t };
    } else range = lastDaysRange(days);
    setLoading(true); setError('');
    const res = await fetchAdminIntlFinance(range.fromIso, range.toIso);
    if (res.error) setError(res.error); else setFinance(res.finance ?? null);
    setLoading(false);
  }, [days, from, to]);

  useEffect(() => { if (days !== 'custom') void load(); }, [days, load]);

  const f = finance;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Période">
          {PERIODS.map(([d, label]) => (
            <button key={d} onClick={() => setDays(d)} aria-pressed={days === d}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${days === d ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/65 hover:text-ink'}`}>{label}</button>
          ))}
          <button onClick={() => setDays('custom')} aria-pressed={days === 'custom'}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${days === 'custom' ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/65 hover:text-ink'}`}>Personnalisée</button>
        </div>
        {days === 'custom' && (
          <>
            <Field label="Du"><input type="date" className={inputSm} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="Au"><input type="date" className={inputSm} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            <button className="inline-flex items-center gap-1.5 rounded-full bg-burgundy px-3.5 py-2 text-sm font-medium text-white disabled:opacity-40" disabled={loading && !!finance} onClick={() => void load()}>Calculer</button>
          </>
        )}
        {loading && f && <Loader2 size={16} className="mb-2 animate-spin text-ink/40" />}
      </div>

      <ErrorNote message={error} />

      {loading && !f ? <Spinner /> : f && (
        <div className={`space-y-4 ${loading ? 'opacity-60' : ''}`}>
          <p className="text-xs text-ink/50">{f.orders} commande{f.orders > 1 ? 's' : ''} payée{f.orders > 1 ? 's' : ''} sur la période. Sommes payées au GP : groupages créés sur la période. Données internes, réservées à l’administration.</p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            <Stat label="Encaissé (clients)" value={formatXof(f.customerPaidXof)} hint={`dont produits ${formatXof(f.productsXof)}`} />
            <Stat label="Recettes d’expédition" value={formatXof(f.shippingRevenueXof)} />
            <Stat label="Commissions boutiques" value={formatXof(f.commissionsXof)} />
            <Stat label="Coûts internes" value={formatXof(f.internalCostXof)} />
            <Stat label="Frais de carte" value={formatXof(f.paymentFeesXof)} hint={`${f.cardFeePercent.toLocaleString('fr-FR')} % du total payé`} />
            <Stat label="Payé aux GP" value={formatXof(f.gpPaidXof)} hint="Montants et frais supplémentaires saisis" />
            {(f.transportCostXof > 0 || f.handlingCostXof > 0) && <Stat label="Transport / manutention (ancien suivi)" value={`${formatXof(f.transportCostXof)} / ${formatXof(f.handlingCostXof)}`} />}
            <Stat label="Poids moyen" value={formatGrams(f.avgWeightG)} hint={`${f.weighedOrders} colis pesé${f.weighedOrders > 1 ? 's' : ''} · ${formatGrams(f.weightGrams)} au total`} />
            <Stat label="Écart moyen réel / estimé" value={f.avgWeightGapG === null ? '—' : `${f.avgWeightGapG > 0 ? '+' : ''}${formatGrams(f.avgWeightGapG)}`} tone={f.avgWeightGapG !== null && f.avgWeightGapG > 0 ? 'negative' : 'neutral'} />
            <Stat label="Délai moyen (expédiée → disponible)" value={f.avgTransitDays === null ? '—' : `${f.avgTransitDays.toLocaleString('fr-FR')} jours`} />
            <Stat label="Commandes par groupage" value={f.ordersPerBatch === null ? '—' : f.ordersPerBatch.toLocaleString('fr-FR')} />
          </dl>
          <div className="grid gap-3 lg:grid-cols-3">
            <GroupTable title="Par pays" groups={f.byCountry} />
            <GroupTable title="Par ville" groups={f.byCity} />
            <GroupTable title="Par partenaire GP" groups={f.byPartner} />
          </div>
        </div>
      )}
    </div>
  );
}

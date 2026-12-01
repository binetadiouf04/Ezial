import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  fetchAdminBatches, fetchAdminIntlOrders, fetchAdminInternational,
  type AdminBatch, type AdminIntlOrder, type AdminOverview,
} from '@/lib/supabaseInternational';
import { missingFxCurrencies } from '@/lib/adminInternationalCore';
import IntlOrders from './international/IntlOrders';
import IntlBatches from './international/IntlBatches';
import IntlSettings from './international/IntlSettings';
import IntlSimulator from './international/IntlSimulator';
import IntlFinance from './international/IntlFinance';
import { Badge, ErrorNote, Spinner, SuccessNote } from './international/ui';

// Ezial Admin › Livraisons › International (Retrait GP vers la France et le Canada).
// Une seule section, cinq sous-onglets. Toutes les règles et tous les calculs viennent du serveur (admin_intl_*) ;
// coûts et marges ne quittent jamais l'administration.

type Tab = 'orders' | 'batches' | 'settings' | 'simulator' | 'finance';
const TABS: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Commandes' },
  { id: 'batches', label: 'Groupages' },
  { id: 'settings', label: 'Réglages' },
  { id: 'simulator', label: 'Simulateur' },
  { id: 'finance', label: 'Rentabilité' },
];
const TAB_KEY = 'ezial-admin-intl-tab';

function readTab(): Tab {
  try {
    const v = sessionStorage.getItem(TAB_KEY);
    return TABS.some((t) => t.id === v) ? (v as Tab) : 'orders';
  } catch {
    return 'orders';
  }
}

export default function AdminInternational({ initial }: { initial?: { overview?: AdminOverview; error?: string } }) {
  const [tab, setTabState] = useState<Tab>(readTab);
  const [overview, setOverview] = useState<AdminOverview | null>(initial?.overview ?? null);
  const [overviewError, setOverviewError] = useState(initial?.error ?? '');
  const [orders, setOrders] = useState<AdminIntlOrder[]>([]);
  const [ordersError, setOrdersError] = useState('');
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [includeDone, setIncludeDone] = useState(false);
  const [batches, setBatches] = useState<AdminBatch[]>([]);
  const [batchesError, setBatchesError] = useState('');
  const [batchesLoading, setBatchesLoading] = useState(true);
  const [highlight, setHighlight] = useState('');
  const [notice, setNotice] = useState('');

  const loadOverview = useCallback(async () => {
    const res = await fetchAdminInternational();
    if (!res.supported) { setOverviewError('Module Ezial International non installé (migration SQL à exécuter).'); return; }
    if (res.error) setOverviewError(res.error);
    else { setOverviewError(''); setOverview(res.overview ?? null); }
  }, []);

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    const res = await fetchAdminIntlOrders(includeDone);
    setOrdersError(res.error ?? '');
    if (!res.error) setOrders(res.orders);
    setOrdersLoading(false);
  }, [includeDone]);

  const loadBatches = useCallback(async () => {
    setBatchesLoading(true);
    const res = await fetchAdminBatches();
    setBatchesError(res.error ?? '');
    if (!res.error) setBatches(res.batches);
    setBatchesLoading(false);
  }, []);

  const setTab = (t: Tab) => {
    setTabState(t);
    if (t === 'batches') void loadBatches(); // budgets à jour après une pesée
    try { sessionStorage.setItem(TAB_KEY, t); } catch { /* navigation privée : sans conséquence */ }
  };

  const reloadShipping = useCallback(async () => { await Promise.all([loadOrders(), loadBatches()]); }, [loadOrders, loadBatches]);

  useEffect(() => { if (!initial?.overview) void loadOverview(); }, [initial, loadOverview]);
  useEffect(() => { void loadOrders(); }, [loadOrders]);
  useEffect(() => { void loadBatches(); }, [loadBatches]);

  const onLocalWeight = useCallback((orderId: string, grams: number | null) => {
    setOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, weightGrams: grams } : o)));
  }, []);

  const onBatchCreated = (reference: string) => {
    setHighlight(reference);
    setNotice(reference ? `Groupage ${reference} créé.` : 'Groupage créé.');
    setTab('batches');
  };

  const refreshAll = async () => { setNotice(''); await Promise.all([loadOverview(), reloadShipping()]); };
  const missingFx = overview ? missingFxCurrencies(overview.countries.filter((c) => c.enabled), overview.fx) : [];
  const incidents = orders.filter((o) => o.incident).length;
  const busy = ordersLoading || batchesLoading;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ink">Livraisons internationales</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink/50">
            Retrait GP · France et Canada
            {overview && (overview.enabled ? <Badge tone="green">Proposé aux clients</Badge> : <Badge>Désactivé pour les clients</Badge>)}
          </p>
        </div>
        <button onClick={() => void refreshAll()} disabled={busy} aria-label="Actualiser" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-line bg-white text-ink/55 hover:text-ink disabled:opacity-50">
          <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>

      {missingFx.length > 0 && (
        <button onClick={() => setTab('settings')} className="flex w-full items-start gap-1.5 rounded-lg bg-amber-50 p-3 text-left text-sm text-amber-800">
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" /> Aucun taux de change valable pour {missingFx.join(', ')} : ces destinations ne sont pas proposées. Ouvrir les réglages.
        </button>
      )}

      <div className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0" role="tablist" aria-label="Sections International">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`-mb-px flex-shrink-0 border-b-2 px-3 py-2 text-sm font-medium transition-colors ${tab === t.id ? 'border-burgundy text-burgundy' : 'border-transparent text-ink/55 hover:text-ink'}`}>
            {t.label}
            {t.id === 'orders' && incidents > 0 && <span className="ml-1.5 rounded-full bg-red-50 px-1.5 text-[11px] text-red-700">{incidents}</span>}
          </button>
        ))}
      </div>

      <SuccessNote message={notice} />

      {tab === 'orders' && (
        <IntlOrders orders={orders} partners={overview?.partners ?? []} loading={ordersLoading} loadError={ordersError} includeDone={includeDone}
          onIncludeDone={setIncludeDone} onReload={reloadShipping} onLocalWeight={onLocalWeight} onBatchCreated={onBatchCreated} />
      )}
      {tab === 'batches' && (
        <IntlBatches batches={batches} orders={orders} partners={overview?.partners ?? []} loading={batchesLoading} loadError={batchesError} highlight={highlight} onChanged={reloadShipping} />
      )}
      {(tab === 'settings' || tab === 'simulator') && !overview && (overviewError ? <ErrorNote message={overviewError} /> : <Spinner />)}
      {tab === 'settings' && overview && <IntlSettings overview={overview} reload={loadOverview} />}
      {tab === 'simulator' && overview && <IntlSimulator overview={overview} />}
      {tab === 'finance' && <IntlFinance />}
      {overview && overviewError && tab !== 'orders' && tab !== 'batches' && <ErrorNote message={overviewError} />}
    </div>
  );
}

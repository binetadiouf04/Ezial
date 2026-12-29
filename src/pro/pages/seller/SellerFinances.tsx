import { useEffect, useState } from 'react';
import { usePro } from '../../ProContext';
import { formatFCFA, formatDate } from '../../data';
import { fetchSellerFinances, type SellerTransactionRow } from '@/lib/supabaseSellerFinances';
import { fetchSellerSubscription } from '@/lib/supabaseSellerSubscription';
import { FREE_COMMISSION_PERCENT, PREMIUM_COMMISSION_PERCENT } from '@/data/subscriptionPlans';
import { fetchOfficialPromoCosts, fetchOfficialSupplierShares } from '@/lib/supabaseMoneySplit';
import { supplierTotals, type SupplierShare } from '@/lib/moneySplitCore';
import FinanceSummary from '../../components/FinanceSummary';
import { StatusChip } from '../../components/StatusChip';
import { Wallet, TrendingUp, Calendar, RefreshCw } from 'lucide-react';
import { AUTO_PAYOUT_TEXT } from '@/lib/sellerPayoutCore';
import {
  fetchSellerFinanceSummary, fetchMyPayoutMethods, fetchMyPayouts,
  type SellerPaymentSummary, type PayoutMethod, type SellerPayout,
} from '@/lib/supabasePayments';
import { SellerPaymentCards, SellerPayoutMethodCard, SellerPayoutHistory } from './SellerPaymentsSection';

// Module paiements (migration Wave / Orange Money) : tant qu'il n'est pas
// installé, la page garde exactement son affichage actuel.
type PaymentsState =
  | { kind: 'missing' }
  | { kind: 'ready'; summary: SellerPaymentSummary | null; methods: PayoutMethod[]; payouts: SellerPayout[]; error: string };

async function loadPaymentsState(shopId: string): Promise<PaymentsState> {
  const [summaryRes, methodsRes, payoutsRes] = await Promise.all([
    fetchSellerFinanceSummary(),
    fetchMyPayoutMethods(shopId),
    fetchMyPayouts(shopId),
  ]);
  if (!summaryRes.supported || !methodsRes.supported || !payoutsRes.supported) return { kind: 'missing' };
  const errors = [summaryRes, methodsRes, payoutsRes].map((r) => ('error' in r ? r.error : '')).filter(Boolean);
  return {
    kind: 'ready',
    summary: 'summary' in summaryRes ? summaryRes.summary : null,
    methods: 'methods' in methodsRes ? methodsRes.methods : [],
    payouts: 'payouts' in payoutsRes ? payoutsRes.payouts : [],
    error: errors.join(' '),
  };
}

export default function SellerFinances() {
  const { sellerSupabaseShopId, sellerShopIsOfficial, sellerMemberSections } = usePro();
  const [transactions, setTransactions] = useState<SellerTransactionRow[]>([]);
  const [grossTotal, setGrossTotal] = useState(0);
  const [commissionTotal, setCommissionTotal] = useState(0);
  const [netTotal, setNetTotal] = useState(0);
  const [availableBalance, setAvailableBalance] = useState(0);
  const [alreadyPaid, setAlreadyPaid] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [commissionRate, setCommissionRate] = useState<number | null>(null);
  // Ezial Boutique : part des fournisseurs, à ne jamais compter comme l'argent d'Ezial. Vide pour les autres boutiques.
  const [shares, setShares] = useState<SupplierShare[]>([]);
  // Codes et offres payés par Ezial : retirés aussi, pour un total net.
  const [promoCosts, setPromoCosts] = useState<Map<string, number>>(new Map());
  const [payments, setPayments] = useState<PaymentsState>({ kind: 'missing' });

  // Real financial history for the signed-in seller's real Supabase shop —
  // never the mock sellerTransactions array, which only ever matched one
  // hardcoded demo shop name and left every real seller's page empty.
  useEffect(() => {
    if (!sellerSupabaseShopId) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    Promise.all([
      fetchSellerFinances(sellerSupabaseShopId),
      fetchSellerSubscription(sellerSupabaseShopId),
      loadPaymentsState(sellerSupabaseShopId),
      sellerShopIsOfficial ? fetchOfficialSupplierShares() : Promise.resolve([]),
      sellerShopIsOfficial ? fetchOfficialPromoCosts() : Promise.resolve(new Map<string, number>()),
    ]).then(([summary, sub, paymentsState, supplierShares, costs]) => {
      if (cancelled) return;
      setShares(supplierShares);
      setPromoCosts(costs);
      setPayments(paymentsState);
      setTransactions(summary.transactions);
      setGrossTotal(summary.grossTotal);
      setCommissionTotal(summary.commissionTotal);
      setNetTotal(summary.netTotal);
      setAvailableBalance(summary.availableBalance);
      setAlreadyPaid(summary.alreadyPaid);
      // The official Ezial shop pays no commission (create_order records 0).
      setCommissionRate(sellerShopIsOfficial ? 0 : sub.isProActive ? PREMIUM_COMMISSION_PERCENT : FREE_COMMISSION_PERCENT);
      setIsLoading(false);
    });
    return () => { cancelled = true; };
  }, [sellerSupabaseShopId, sellerShopIsOfficial]);

  const reloadPayments = async () => {
    if (!sellerSupabaseShopId) return;
    setPayments(await loadPaymentsState(sellerSupabaseShopId));
  };

  const commissionHint = commissionRate === 0 ? 'Aucune commission' : `${commissionRate ?? FREE_COMMISSION_PERCENT} %, déduite automatiquement`;

  // Seulement les ventes affichées ici : une commande annulée ou retirée du registre ne compte pas.
  const listedOrders = new Set(transactions.filter((t) => t.payout !== 'cancelled').map((t) => t.orderId));
  const countedShares = shares.filter((s) => listedOrders.has(s.orderId));
  const suppliers = supplierTotals(countedShares);
  const suppliersTotal = suppliers.reduce((sum, s) => sum + s.amount, 0);
  const promoTotal = [...promoCosts].reduce((sum, [id, amount]) => sum + (listedOrders.has(id) ? amount : 0), 0);
  const salesTotal = transactions.filter((t) => t.payout !== 'cancelled').reduce((sum, t) => sum + t.net, 0);

  const now = Date.now();
  const weeklyNet = transactions
    .filter((t) => now - new Date(t.date).getTime() < 7 * 24 * 60 * 60 * 1000)
    .reduce((sum, t) => sum + t.net, 0);
  const yearlyNet = transactions
    .filter((t) => new Date(t.date).getFullYear() === new Date().getFullYear())
    .reduce((sum, t) => sum + t.net, 0);

  if (!sellerSupabaseShopId) {
    return (
      <div className="card p-10 text-center">
        <Wallet size={36} className="mx-auto text-ink/20" />
        <p className="mt-3 text-sm text-ink/55">Aucune boutique liée à ce compte. Contactez Ezial.</p>
      </div>
    );
  }

  if (isLoading) {
    return <div className="p-10 text-center"><p className="text-sm text-ink/50">Chargement…</p></div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">Finances</h1>
      </div>

      {/* Summary — remplacé par « Mes paiements » (calculé par le serveur)
          une fois le module paiements installé. */}
      {payments.kind === 'ready' && payments.summary ? (
        <SellerPaymentCards summary={payments.summary} />
      ) : (
        <FinanceSummary
          rows={[
            { label: 'Ventes brutes', value: grossTotal, hint: `${transactions.length} transaction${transactions.length > 1 ? 's' : ''}` },
            { label: 'Commission Ezial', value: -commissionTotal, hint: commissionHint },
            { label: 'Montant net', value: netTotal, accent: true },
          ]}
        />
      )}
      {payments.kind === 'ready' && payments.error && <p className="text-sm text-burgundy">{payments.error}</p>}

      {suppliers.length > 0 && (
        <section className="space-y-3" aria-labelledby="part-fournisseurs">
          <h2 id="part-fournisseurs" className="text-sm font-semibold text-ink">À qui est l’argent des ventes</h2>
          <FinanceSummary
            rows={[
              { label: 'Total des ventes', value: salesTotal, hint: 'Au prix promo quand il y en a un' },
              ...(promoTotal > 0 ? [{ label: 'Codes et offres', value: -promoTotal, hint: 'Réductions payées par Ezial' }] : []),
              ...suppliers.map((s) => ({ label: s.name, value: -s.amount, hint: s.costMissing ? 'Prix d’achat manquant' : s.unpaid > 0 ? `Reste à payer : ${formatFCFA(s.unpaid)}` : 'Fournisseur payé' })),
              { label: 'Reste à Ezial', value: salesTotal - promoTotal - suppliersTotal, accent: true },
            ]}
          />
        </section>
      )}

      {/* Solde (sans module paiements : déjà affiché par « Mes paiements » sinon) */}
      {payments.kind !== 'ready' && (
        <div className="grid grid-cols-2 gap-3">
          <div className="card p-4">
            <p className="text-xs font-medium text-ink/50 flex items-center gap-1.5"><Wallet size={14} /> À verser</p>
            <p className="mt-1.5 font-display text-xl font-semibold text-burgundy">{formatFCFA(availableBalance)}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-ink/50">Déjà versé</p>
            <p className="mt-1.5 font-display text-xl font-semibold text-ink">{formatFCFA(alreadyPaid)}</p>
          </div>
        </div>
      )}

      {/* Versements automatiques : aucune demande à faire. */}
      <div className="card flex items-start gap-3 p-4">
        <RefreshCw size={17} strokeWidth={1.6} className="mt-0.5 flex-shrink-0 text-burgundy" />
        <div>
          <p className="text-sm font-semibold text-ink">Versements automatiques</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink/55">{AUTO_PAYOUT_TEXT}</p>
        </div>
      </div>

      {payments.kind === 'ready' && (
        <>
          {/* Compte de versement : la propriétaire seulement. */}
          {!sellerMemberSections && <SellerPayoutMethodCard methods={payments.methods} onSubmitted={reloadPayments} />}
          {!sellerMemberSections && <SellerPayoutHistory payouts={payments.payouts} />}
        </>
      )}

      {/* Period summaries */}
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-xs font-medium text-ink/50 flex items-center gap-1.5"><Calendar size={14} /> Solde semaine</p>
          <p className="mt-1.5 font-display text-xl font-semibold text-ink">{formatFCFA(weeklyNet)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-medium text-ink/50 flex items-center gap-1.5"><TrendingUp size={14} /> Solde annuel</p>
          <p className="mt-1.5 font-display text-xl font-semibold text-ink">{formatFCFA(yearlyNet)}</p>
        </div>
      </div>

      {/* Transaction history */}
      <div>
        <h2 className="text-sm font-semibold text-ink mb-3">Transactions</h2>
        <div className="card divide-y divide-line">
          {transactions.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink/45">Aucune transaction</p>
          ) : (
            transactions.map((t) => (
              <div key={t.id} className="p-4">
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="min-w-0">
                    <span className="font-mono text-sm font-semibold text-ink">{t.orderNumber ?? t.id}</span>
                    <p className="text-xs text-ink/45 mt-0.5">{formatDate(t.date)}</p>
                  </div>
                  <StatusChip status={t.payout} />
                </div>
                <div className="space-y-1 text-sm">
                  <div className="flex justify-between"><span className="text-ink/55">Vente</span><span className="font-medium text-ink">{formatFCFA(t.gross)}</span></div>
                  {!sellerShopIsOfficial && <div className="flex justify-between"><span className="text-ink/55">Commission Ezial</span><span className="font-medium text-ink/50">-{formatFCFA(t.commission)}</span></div>}
                  {(promoCosts.get(t.orderId ?? '') ?? 0) > 0 && <div className="flex justify-between"><span className="text-ink/55">Code ou offre</span><span className="font-medium text-ink/50">-{formatFCFA(promoCosts.get(t.orderId ?? '') ?? 0)}</span></div>}
                  {supplierTotals(shares.filter((s) => s.orderId === t.orderId)).map((s) => (
                    <div key={s.name} className="flex justify-between gap-3"><span className="text-ink/55">{s.name} <span className="text-ink/40">({s.unpaid > 0 ? 'à payer' : 'payé'})</span></span><span className="flex-shrink-0 font-medium text-ink/50">-{formatFCFA(s.amount)}</span></div>
                  ))}
                  <div className="flex justify-between border-t border-line pt-1"><span className="font-medium text-ink">{sellerShopIsOfficial ? 'Reste à Ezial' : 'Montant net'}</span><span className="font-semibold text-ink">{formatFCFA(t.net - (promoCosts.get(t.orderId ?? '') ?? 0) - shares.filter((s) => s.orderId === t.orderId).reduce((sum, s) => sum + s.amount, 0))}</span></div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

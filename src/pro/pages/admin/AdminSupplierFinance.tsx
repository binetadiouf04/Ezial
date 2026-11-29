import { Fragment, useCallback, useEffect, useState } from 'react';
import { formatDateTime, formatFCFA } from '../../data';
import {
  fetchSupplierFinance, addOrderFinanceEntry, deleteOrderFinanceEntry, fetchOrderFinanceEntries,
  type SupplierFinance, type SupplierFinanceOrder, type OrderFinanceEntry, type FinanceEntryKind,
} from '@/lib/supabaseAdminSupplierFinance';
import { Loader2, AlertCircle, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';

// Suivi financier des commandes fournisseurs d'Ezial Boutique. Réservé à l'administration.
// Seules les commandes payées par le client comptent ; rien n'est estimé.

type Period = '7' | '30' | 'month' | 'all';
const PERIOD_LABELS: Record<Period, string> = { '7': '7 jours', '30': '30 jours', month: 'Mois en cours', all: 'Tout' };
const KIND_LABELS: Record<FinanceEntryKind, string> = { payment_fee: 'Frais de paiement', logistics_cost: 'Coût logistique' };

function periodRange(p: Period): { from: string | null; to: string | null } {
  if (p === 'all') return { from: null, to: null };
  const now = new Date();
  if (p === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1).toISOString(), to: null };
  const days = Number(p);
  return { from: new Date(now.getTime() - days * 86_400_000).toISOString(), to: null };
}

const errorBox = (msg: string) => (
  <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {msg}</p>
);

function Card({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs text-ink/55">{label}</p>
      <p className="mt-1 font-display text-xl font-semibold text-ink">{formatFCFA(value)}</p>
      {hint && <p className="mt-1 text-xs text-ink/45">{hint}</p>}
    </div>
  );
}

function OrderDetail({ order, onChanged }: { order: SupplierFinanceOrder; onChanged: () => void }) {
  const [entries, setEntries] = useState<OrderFinanceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<FinanceEntryKind>('payment_fee');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchOrderFinanceEntries(order.order_id);
    setEntries(res.rows); setError(res.error ?? ''); setLoading(false);
  }, [order.order_id]);
  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    const value = Number(amount);
    if (amount.trim() === '' || !Number.isInteger(value) || value < 0) { setError('Saisissez un montant entier en FCFA (0 ou plus).'); return; }
    setBusy(true); setError('');
    const res = await addOrderFinanceEntry(order.order_id, kind, value, note);
    if (res.error) setError(res.error);
    else { setAmount(''); setNote(''); await load(); onChanged(); }
    setBusy(false);
  };

  const remove = async (e: OrderFinanceEntry) => {
    if (!window.confirm(`Supprimer cette saisie (${KIND_LABELS[e.kind]} : ${formatFCFA(e.amount)}) ?`)) return;
    setBusy(true); setError('');
    const res = await deleteOrderFinanceEntry(e.id);
    if (res.error) setError(res.error);
    else { await load(); onChanged(); }
    setBusy(false);
  };

  return (
    <div className="space-y-3 p-3">
      <dl className="grid grid-cols-2 gap-2 text-xs text-ink/65 sm:grid-cols-4">
        <div><dt>Reste dû au fournisseur</dt><dd className="font-medium text-ink">{formatFCFA(order.supplier_due)}</dd></div>
        <div><dt>Remboursements fournisseur</dt><dd className="font-medium text-ink">{formatFCFA(order.supplier_refunds)}</dd></div>
        <div><dt>Frais de paiement saisis</dt><dd className="font-medium text-ink">{formatFCFA(order.payment_fees)}</dd></div>
        <div><dt>Coûts logistiques saisis</dt><dd className="font-medium text-ink">{formatFCFA(order.logistics_costs)}</dd></div>
      </dl>
      {order.cost_missing && <p className="text-xs text-amber-800">Prix fournisseur manquant sur au moins un article : le coût d’achat est incomplet.</p>}
      {error && errorBox(error)}
      {loading ? <Loader2 size={16} className="animate-spin text-ink/30" /> : entries.length === 0 ? (
        <p className="text-xs text-ink/45">Aucune saisie pour cette commande.</p>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {entries.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-3 p-2 text-sm">
              <span>
                <span className="font-medium text-ink">{KIND_LABELS[e.kind] ?? e.kind}</span> : {formatFCFA(e.amount)}
                <span className="block text-xs text-ink/45">{formatDateTime(e.created_at)}{e.note ? ` — ${e.note}` : ''}</span>
              </span>
              <button type="button" className="text-burgundy hover:opacity-70" onClick={() => void remove(e)} disabled={busy} aria-label="Supprimer la saisie"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-[auto_8rem_1fr_auto]">
        <select className="input-field" value={kind} onChange={(e) => setKind(e.target.value as FinanceEntryKind)} aria-label="Type de saisie">
          <option value="payment_fee">{KIND_LABELS.payment_fee}</option>
          <option value="logistics_cost">{KIND_LABELS.logistics_cost}</option>
        </select>
        <input className="input-field" type="number" inputMode="numeric" min={0} step={1} placeholder="Montant FCFA" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Montant en FCFA" />
        <input className="input-field" type="text" placeholder="Note (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        <button className="btn-primary" onClick={() => void submit()} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Ajouter</button>
      </div>
    </div>
  );
}

export default function AdminSupplierFinance() {
  const [period, setPeriod] = useState<Period>('30');
  const [finance, setFinance] = useState<SupplierFinance | null>(null);
  const [loading, setLoading] = useState(true);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { from, to } = periodRange(period);
    const res = await fetchSupplierFinance(from, to);
    if (!res.supported) setSupported(false);
    else { setSupported(true); setFinance(res.finance); setError(res.error ?? ''); }
    setLoading(false);
  }, [period]);

  useEffect(() => { setLoading(true); void load(); }, [load]);

  const t = finance?.totals;

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold text-ink">Suivi financier des commandes fournisseurs</h1>
      <p className="text-sm text-ink/55">Seules les commandes payées par le client comptent dans ces chiffres. Les versements aux vendeurs partenaires ne sont pas inclus.</p>

      <div className="flex items-center gap-3">
        <label htmlFor="finance-period" className="text-sm text-ink/65">Période</label>
        <select id="finance-period" className="input-field !w-auto" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => <option key={p} value={p}>{PERIOD_LABELS[p]}</option>)}
        </select>
      </div>

      {error && errorBox(error)}
      {loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : !supported ? (
        <div className="card p-8 text-center"><p className="text-sm text-ink/55">Le suivi financier des commandes fournisseurs n’est pas encore installé en production.</p></div>
      ) : !t || !finance ? null : (
        <>
          {t.netMarginIsPartial && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Marge nette partielle : {t.ordersWithoutPaymentFee} commande(s) sans frais de paiement saisis, {t.ordersWithoutLogisticsCost} sans coût logistique saisi, {t.ordersWithMissingCost} avec prix fournisseur manquant. Saisissez les montants réels ci-dessous : rien n’est estimé.
            </p>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-ink">Synthèse</h2>
            <p className="text-xs text-ink/55">{t.paidOrders} commande(s) payée(s) sur {t.orders} commande(s) dans la période.</p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Card label="Chiffre d’affaires produits" value={t.productRevenue} />
              <Card label="Frais de livraison facturés" value={t.deliveryFeesBilled} hint="Présentés à part, non inclus dans le chiffre d’affaires produits" />
              <Card label="Coûts d’achat fournisseurs" value={t.purchaseCosts} />
              <Card label="Déjà payé aux fournisseurs" value={t.supplierPaid} />
              <Card label="Restant dû aux fournisseurs" value={t.supplierRemaining} />
              <Card label="Versements en attente" value={t.supplierPendingPayouts} />
              <Card label="Frais de paiement saisis" value={t.paymentFeesEntered} />
              <Card label="Coûts logistiques saisis" value={t.logisticsCostsEntered} />
              <Card label="Remboursements fournisseurs" value={t.supplierRefunds} />
              <Card label="Marge brute" value={t.grossMargin} />
              <Card label={t.netMarginIsPartial ? 'Marge nette (partielle)' : 'Marge nette'} value={t.netMargin} />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-ink">Détail par commande</h2>
            {finance.orders.length === 0 ? (
              <div className="card p-8 text-center"><p className="text-sm text-ink/45">Aucune commande fournisseur sur cette période.</p></div>
            ) : (
              <div className="card overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-ink/55">
                    <tr>
                      <th className="p-2">Commande</th><th className="p-2">Date</th><th className="p-2">Payée</th>
                      <th className="p-2 text-right">CA produits</th><th className="p-2 text-right">Livraison</th>
                      <th className="p-2 text-right">Coût d’achat</th><th className="p-2 text-right">Payé fournisseur</th>
                      <th className="p-2 text-right">Frais de paiement</th><th className="p-2 text-right">Coût logistique</th><th className="p-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {finance.orders.map((o) => {
                      const open = openId === o.order_id;
                      return (
                        <Fragment key={o.order_id}>
                          <tr className="border-t border-line">
                            <td className="p-2 font-medium text-ink">{o.order_number ?? o.order_id.slice(0, 8)}</td>
                            <td className="p-2 whitespace-nowrap">{formatDateTime(o.created_at)}</td>
                            <td className="p-2">{o.paid ? 'Oui' : 'Non'}</td>
                            <td className="p-2 text-right">{formatFCFA(o.product_revenue)}</td>
                            <td className="p-2 text-right">{formatFCFA(o.delivery_fee)}</td>
                            <td className="p-2 text-right">{o.cost_missing ? <span className="text-amber-800">Manquant</span> : formatFCFA(o.purchase_cost)}</td>
                            <td className="p-2 text-right">{formatFCFA(o.supplier_paid)}</td>
                            <td className="p-2 text-right">{formatFCFA(o.payment_fees)}</td>
                            <td className="p-2 text-right">{formatFCFA(o.logistics_costs)}</td>
                            <td className="p-2">
                              <button type="button" className="text-burgundy" onClick={() => setOpenId(open ? null : o.order_id)} aria-expanded={open} aria-label={open ? 'Masquer le détail' : 'Afficher le détail'}>
                                {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                              </button>
                            </td>
                          </tr>
                          {open && <tr className="bg-cream/40"><td colSpan={10}><OrderDetail order={o} onChanged={() => void load()} /></td></tr>}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

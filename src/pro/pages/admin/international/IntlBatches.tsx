import { useCallback, useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ExternalLink, Loader2, Printer } from 'lucide-react';
import {
  BATCH_STATUS_LABELS, adminIntlUpdateBatch, formatMoney,
  type AdminBatch, type AdminIntlOrder, type AdminPartner,
} from '@/lib/supabaseInternational';
import {
  BATCH_FLOW, batchPaymentForm, buildBatchPaymentPatch, formatGrams, formatKg, formatSignedXof, formatXof, marginTone, nextBatchStatus,
  type BatchPaymentForm,
} from '@/lib/adminInternationalCore';
import { formatDate } from '../../../data';
import LabelPrintDialog from './IntlLabels';
import { Badge, ErrorNote, Field, MarginValue, Spinner, Stat, SuccessNote, btnSm, btnSmPrimary, inputSm } from './ui';

// Groupages (lots remis à un GP) : budget calculé par le serveur, paiement au GP, statut répercuté aux commandes.

const BATCH_TONE: Record<string, 'neutral' | 'violet' | 'green'> = { open: 'neutral', handed_over: 'violet', in_transit: 'violet', available: 'green', closed: 'neutral' };
const BATCH_NOTIFY = ['handed_over', 'in_transit', 'available'];

function BatchCard({ batch, orders, partner, defaultOpen, onChanged }: {
  batch: AdminBatch; orders: AdminIntlOrder[]; partner: AdminPartner | undefined; defaultOpen: boolean; onChanged: () => Promise<void>;
}) {
  const b = batch.budget;
  const [open, setOpen] = useState(defaultOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [labels, setLabels] = useState<AdminIntlOrder[] | null>(null);
  const [form, setForm] = useState<BatchPaymentForm>(() => batchPaymentForm(batch, partner?.currency ?? b.currency));
  const set = (k: keyof BatchPaymentForm) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const next = nextBatchStatus(batch.status);
  const margin = b.actualMarginXof ?? b.forecastMarginXof;
  const closeLabels = useCallback(() => setLabels(null), []);

  const update = async (patch: Record<string, unknown>, success: string) => {
    setBusy(true); setError(''); setDone('');
    const res = await adminIntlUpdateBatch(batch.id, patch);
    if (res.error) setError(res.error); else setDone(success);
    await onChanged();
    setBusy(false);
  };

  const changeStatus = async (status: string) => {
    if (status === batch.status) return;
    const label = BATCH_STATUS_LABELS[status] ?? status;
    const notify = BATCH_NOTIFY.includes(status) ? ` Les ${b.orders} commande${b.orders > 1 ? 's' : ''} du groupage suivent ce statut et les clients sont prévenus.` : '';
    if (!window.confirm(`Passer le groupage ${batch.reference} à « ${label} » ?${notify}`)) return;
    await update({ status }, `Groupage ${batch.reference} : ${label}.`);
  };

  const savePayment = async () => {
    const parsed = buildBatchPaymentPatch(form);
    if (!parsed.ok) { setError(parsed.error); setDone(''); return; }
    await update(parsed.value, 'Paiement et informations de transport enregistrés.');
  };

  return (
    <article className="card">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full p-4 text-left">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-semibold text-ink">{batch.reference}</span>
              <Badge tone={BATCH_TONE[batch.status] ?? 'neutral'}>{BATCH_STATUS_LABELS[batch.status] ?? batch.status}</Badge>
              {b.provisional && <Badge tone="amber">Provisoire</Badge>}
            </p>
            <p className="mt-1 text-sm text-ink/70"><span className="font-medium text-ink">{batch.city}</span>{batch.country ? `, ${batch.country}` : ''} · GP : {batch.partnerName ?? '—'}</p>
            <p className="mt-0.5 text-xs text-ink/50">
              {b.orders} commande{b.orders > 1 ? 's' : ''} · {formatGrams(b.budgetWeightG)}{b.missingWeights > 0 ? ` · ${b.missingWeights} à peser` : ''} · créé le {formatDate(batch.createdAt)}
              {batch.departureDate ? ` · départ ${formatDate(batch.departureDate)}` : ''}
            </p>
          </div>
          <div className="flex flex-shrink-0 flex-col items-end gap-1">
            <span className="text-[11px] text-ink/45">{b.actualMarginXof !== null ? 'Marge réelle' : 'Marge prév.'}</span>
            <span className={`text-sm font-semibold ${marginTone(margin) === 'negative' ? 'text-red-700' : 'text-ink'}`}>{margin === null ? '—' : formatXof(margin)}</span>
            <ChevronDown size={16} className={`text-ink/35 transition-transform ${open ? 'rotate-180' : ''}`} />
          </div>
        </div>
      </button>

      {open && (
        <div className="space-y-4 border-t border-line p-4">
          <ErrorNote message={error} />
          <SuccessNote message={done} />

          <div className="flex flex-wrap gap-2">
            {next && (
              <button className={btnSmPrimary} disabled={busy} onClick={() => void changeStatus(next)}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />} Passer à « {BATCH_STATUS_LABELS[next]} »
              </button>
            )}
            <select aria-label="Statut du groupage" className={`${inputSm} w-auto`} disabled={busy} value={batch.status} onChange={(e) => void changeStatus(e.target.value)}>
              {BATCH_FLOW.map((s) => <option key={s} value={s}>{BATCH_STATUS_LABELS[s]}</option>)}
            </select>
            <button className={btnSm} disabled={orders.length === 0} onClick={() => setLabels(orders)}>
              <Printer size={14} /> Étiquettes ({orders.length})
            </button>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">Budget {b.provisional && <span className="font-normal text-amber-700">· provisoire{b.missingWeights > 0 ? ` (${b.missingWeights} colis à peser)` : ' (taux de change manquant)'}</span>}</h3>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Commandes / colis" value={`${b.orders} / ${b.parcels}`} />
              <Stat label="Poids estimé" value={formatGrams(b.estimatedWeightG)} />
              <Stat label="Poids réel" value={formatGrams(b.realWeightG)} hint={b.missingWeights > 0 ? `${b.missingWeights} colis restant à peser` : 'Tous les colis pesés'} />
              <Stat label="Poids facturable GP" value={formatKg(b.billableKg)} />
              <Stat label="Tarif GP" value={b.supplierRatePerKg === null ? 'Non renseigné' : `${formatMoney(b.supplierRatePerKg, b.currency)} / kg`} />
              <Stat label="Coût GP prévisionnel" value={formatMoney(b.forecastCost, b.currency)} hint={b.forecastCostXof === null ? 'Taux de change manquant' : formatXof(b.forecastCostXof)} />
              <Stat label="Recettes d’expédition" value={formatXof(b.revenueXof)} />
              <Stat label="Coûts internes" value={formatXof(b.internalCostXof)} />
              <Stat label="Frais de paiement (carte)" value={formatXof(b.paymentFeesXof)} hint="Estimés sur le total des commandes" />
              <Stat label="Marge prévisionnelle" value={b.forecastMarginXof === null ? '—' : formatXof(b.forecastMarginXof)} tone={marginTone(b.forecastMarginXof)} hint={b.provisional ? 'Provisoire' : undefined} />
              <Stat label="Payé au GP" value={b.paidXof === null ? 'Pas encore' : formatXof(b.paidXof)} hint={b.extraFeesXof ? `+ ${formatXof(b.extraFeesXof)} de frais` : undefined} />
              <Stat label="Écart réel / prévu" value={b.varianceXof === null ? '—' : formatSignedXof(b.varianceXof)} tone={b.varianceXof === null || b.varianceXof === 0 ? 'neutral' : b.varianceXof > 0 ? 'negative' : 'positive'} />
              <Stat label="Marge réelle" value={b.actualMarginXof === null ? '—' : formatXof(b.actualMarginXof)} tone={marginTone(b.actualMarginXof)} />
            </dl>
          </div>

          {orders.length > 0 && (
            <details className="rounded-lg border border-line">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-ink">Commandes du groupage ({orders.length})</summary>
              <ul className="divide-y divide-line text-xs">
                {orders.map((o) => (
                  <li key={o.orderId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span><span className="font-mono font-semibold text-ink">{o.orderNumber}</span>{o.parcelCode ? <span className="ml-1.5 font-mono text-ink/50">{o.parcelCode}</span> : null} · {o.city} · {o.recipientName}</span>
                    <span className={o.weightGrams === null ? 'text-amber-700' : 'text-ink/60'}>{o.weightGrams === null ? `à peser (est. ${formatGrams(o.estimatedWeightG)})` : formatGrams(o.weightGrams)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <div className="space-y-3 rounded-lg border border-line p-3">
            <h3 className="text-sm font-semibold text-ink">Paiement au GP et transport</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Montant payé"><input className={inputSm} inputMode="decimal" value={form.paidAmount} onChange={set('paidAmount')} placeholder="ex. 152,40" /></Field>
              <Field label="Devise"><input className={`${inputSm} uppercase`} maxLength={3} value={form.paidCurrency} onChange={set('paidCurrency')} /></Field>
              <Field label="Mode de paiement"><input className={inputSm} value={form.paymentMethod} onChange={set('paymentMethod')} placeholder="Wave, espèces, virement…" /></Field>
              <Field label="Référence du paiement"><input className={inputSm} value={form.paymentReference} onChange={set('paymentReference')} /></Field>
              <Field label="Lien du reçu" className="col-span-2"><input className={inputSm} type="url" inputMode="url" value={form.receiptUrl} onChange={set('receiptUrl')} placeholder="https://…" /></Field>
              <Field label="Date de départ"><input className={inputSm} type="date" value={form.departureDate} onChange={set('departureDate')} /></Field>
              <Field label="Référence transport"><input className={inputSm} value={form.carrierReference} onChange={set('carrierReference')} placeholder="vol, n° de lot GP…" /></Field>
              <Field label="Frais supplémentaires (FCFA)"><input className={inputSm} inputMode="numeric" value={form.extraFeesXof} onChange={set('extraFeesXof')} /></Field>
              <Field label="Notes" className="col-span-2 sm:col-span-3"><input className={inputSm} value={form.notes} onChange={set('notes')} /></Field>
            </div>
            <p className="text-[11px] text-ink/45">Le montant en FCFA est calculé par le serveur avec le taux de change en vigueur. Laisser un champ vide l’efface.</p>
            <div className="flex flex-wrap items-center gap-3">
              <button className={btnSmPrimary} disabled={busy} onClick={() => void savePayment()}>{busy && <Loader2 size={14} className="animate-spin" />} Enregistrer</button>
              {batch.receiptUrl && /^https?:\/\//i.test(batch.receiptUrl) && (
                <a href={batch.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-burgundy hover:underline">Voir le reçu <ExternalLink size={12} /></a>
              )}
              {b.paidXof !== null && (
                <span className="text-xs text-ink/60">
                  Payé : {formatXof(b.paidXof)}{b.varianceXof !== null ? ` · écart ${formatSignedXof(b.varianceXof)}` : ''} · marge réelle <MarginValue value={b.actualMarginXof}>{b.actualMarginXof === null ? '—' : formatXof(b.actualMarginXof)}</MarginValue>
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {labels && <LabelPrintDialog orders={labels} title={`Étiquettes du groupage ${batch.reference}`} onClose={closeLabels} />}
    </article>
  );
}

export default function IntlBatches({ batches, orders, partners, loading, loadError, highlight, onChanged }: {
  batches: AdminBatch[]; orders: AdminIntlOrder[]; partners: AdminPartner[]; loading: boolean; loadError: string; highlight: string; onChanged: () => Promise<void>;
}) {
  const [view, setView] = useState<'active' | 'closed'>('active');
  const byBatch = useMemo(() => {
    const map = new Map<string, AdminIntlOrder[]>();
    for (const o of orders) if (o.batchId) map.set(o.batchId, [...(map.get(o.batchId) ?? []), o]);
    return map;
  }, [orders]);
  const shown = batches.filter((b) => (view === 'closed' ? b.status === 'closed' : b.status !== 'closed'));
  const activeCount = batches.filter((b) => b.status !== 'closed').length;

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5" role="group" aria-label="Filtrer les groupages">
        {([['active', `En cours (${activeCount})`], ['closed', `Clôturés (${batches.length - activeCount})`]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setView(id)} aria-pressed={view === id}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium ${view === id ? 'border-burgundy bg-burgundy text-white' : 'border-line bg-white text-ink/65 hover:text-ink'}`}>{label}</button>
        ))}
      </div>
      <ErrorNote message={loadError} />
      {loading && batches.length === 0 ? <Spinner /> : shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-ink/45">
          {view === 'active' ? 'Aucun groupage en cours. Créez-en un depuis « Commandes » : cochez les commandes prêtes puis « Créer un groupage ».' : 'Aucun groupage clôturé.'}
        </div>
      ) : (
        <div className={`space-y-3 ${loading ? 'opacity-60' : ''}`}>
          {shown.map((b) => (
            <BatchCard key={b.id} batch={b} orders={byBatch.get(b.id) ?? []} partner={partners.find((p) => p.id === b.partnerId)} defaultOpen={b.reference === highlight} onChanged={onChanged} />
          ))}
        </div>
      )}
      <p className="text-[11px] text-ink/40">Les commandes récupérées n’apparaissent dans un groupage que si « Inclure les commandes récupérées » est coché dans Commandes. Le budget, lui, compte toujours toutes les commandes du groupage.</p>
    </div>
  );
}

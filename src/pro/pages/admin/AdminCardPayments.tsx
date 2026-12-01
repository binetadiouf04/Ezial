import { useCallback, useEffect, useState } from 'react';
import { formatFCFA } from '../../data';
import {
  estimateCardFee, fetchCardOverview, recordCardSettlement, setCardEnabled, setCardFees, type CardOverview,
} from '@/lib/supabaseAdminCardPayments';
import { AlertCircle, CheckCircle2, CircleOff, CreditCard, Loader2 } from 'lucide-react';

// Ezial Admin — paiement par carte bancaire (Visa / Mastercard) via Bictorys.
// Interrupteur : la base refuse de l'allumer tant que les identifiants Bictorys de PRODUCTION ne sont pas
// vérifiés (état enregistré par la tâche de vérification toutes les 5 minutes). Frais : pour le suivi seulement
// (ils ne changent jamais le prix payé par le client, les commissions ni les versements).

const STATUS_LABELS: Record<string, string> = {
  initiated: 'Créé', pending: 'En attente', confirmed: 'Payé', failed: 'Refusé', cancelled: 'Annulé',
  expired: 'Expiré / abandonné', superseded: 'Remplacé', duplicate: 'Double paiement',
};
const STATUS_STYLES: Record<string, string> = {
  confirmed: 'bg-green-50 text-green-700', pending: 'bg-amber-50 text-amber-700', initiated: 'bg-blue-50 text-blue-700',
  failed: 'bg-burgundy/10 text-burgundy', duplicate: 'bg-burgundy/10 text-burgundy',
};

function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function AdminCardPayments({ reloadKey = 0 }: { reloadKey?: number }) {
  const [overview, setOverview] = useState<CardOverview | null>(null);
  const [state, setState] = useState<'loading' | 'missing' | 'ready'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState('');
  const [fixed, setFixed] = useState('');
  const [settleAmount, setSettleAmount] = useState('');
  const [settleDate, setSettleDate] = useState('');
  const [settleRef, setSettleRef] = useState('');

  const load = useCallback(async () => {
    const res = await fetchCardOverview();
    if (!res.supported) { setState('missing'); return; }
    setState('ready');
    if (res.error) { setError(res.error); return; }
    setOverview(res.overview ?? null);
    setPercent(res.overview?.feePercent === null || res.overview?.feePercent === undefined ? '' : String(res.overview.feePercent));
    setFixed(res.overview?.feeFixed === null || res.overview?.feeFixed === undefined ? '' : String(res.overview.feeFixed));
  }, []);

  useEffect(() => { void load(); }, [load, reloadKey]);

  const toggle = async (next: boolean) => {
    if (next && !window.confirm('Proposer le paiement par carte bancaire à tous les clients ? Les paiements seront réels.')) return;
    setBusy(true); setError('');
    const res = await setCardEnabled(next);
    if (res.error) setError(res.error);
    await load();
    setBusy(false);
  };

  const saveFees = async () => {
    const p = percent.trim() === '' ? null : Number(percent.replace(',', '.'));
    const f = fixed.trim() === '' ? null : Number(fixed.replace(/\s/g, ''));
    if ((p !== null && (!Number.isFinite(p) || p < 0 || p > 20)) || (f !== null && (!Number.isInteger(f) || f < 0 || f > 100000))) {
      setError('Frais invalides : pourcentage entre 0 et 20, montant fixe entier entre 0 et 100 000 FCFA.');
      return;
    }
    setBusy(true); setError('');
    const res = await setCardFees(p, f);
    if (res.error) setError(res.error);
    await load();
    setBusy(false);
  };

  const saveSettlement = async () => {
    const amount = Number(settleAmount.replace(/\s/g, ''));
    if (!Number.isInteger(amount) || amount <= 0) { setError('Montant du reversement invalide.'); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(settleDate)) { setError('Date de réception obligatoire.'); return; }
    if (!settleRef.trim()) { setError('La référence du virement est obligatoire.'); return; }
    if (!window.confirm(`Confirmez-vous avoir reçu ${formatFCFA(amount)} de Bictorys sur le compte d’Ezial ?`)) return;
    setBusy(true); setError('');
    const res = await recordCardSettlement(amount, settleDate, settleRef);
    if (res.error) setError(res.error); else { setSettleAmount(''); setSettleDate(''); setSettleRef(''); }
    await load();
    setBusy(false);
  };

  if (state === 'loading') return <div className="card p-6 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>;
  if (state === 'missing') {
    return (
      <section className="card p-5 text-sm text-ink/60">
        <p className="flex items-center gap-2 font-semibold text-ink"><CreditCard size={17} className="text-burgundy" /> Carte bancaire (Bictorys)</p>
        <p className="mt-1">Module pas encore installé (migration SQL paiement-carte-bictorys à exécuter).</p>
      </section>
    );
  }

  const o = overview;
  const fresh = !!o?.apiCheckedAt && Date.now() - Date.parse(o.apiCheckedAt) < 60 * 60 * 1000;
  const live = !!o && o.apiReady && o.apiEnvironment === 'live' && fresh;
  const envLabel = o?.apiEnvironment === 'live' ? 'production' : o?.apiEnvironment === 'test' ? 'test' : 'non configuré';

  return (
    <section className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink"><CreditCard size={18} className="text-burgundy" /> Carte bancaire (Bictorys)</h2>
        <p className="mt-0.5 text-xs text-ink/50">Visa et Mastercard sur la page sécurisée Bictorys. Ezial ne stocke aucune donnée de carte. Wave et Orange Money restent en direct.</p>
      </div>

      {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}

      {o && (
        <>
          <div className="card space-y-3 p-4 text-sm">
            <p className="flex items-center gap-2">
              {o.apiReady && fresh ? <CheckCircle2 size={16} className="text-green-700" /> : <CircleOff size={16} className="text-ink/40" />}
              <span className="font-medium text-ink">API Bictorys : {o.apiReady && fresh ? `prête (${envLabel})` : 'non opérationnelle'}</span>
            </p>
            {o.apiError && <p className="text-xs text-burgundy">{o.apiError}</p>}
            <p className="text-xs text-ink/50">Dernière vérification : {o.apiCheckedAt ? formatDateTime(o.apiCheckedAt) : 'jamais'} · Remboursement par API : {o.apiRefund ? 'activé' : 'désactivé (dashboard Bictorys)'}</p>
            {o.apiEnvironment === 'test' && o.apiReady && (
              <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">Mode test : la carte n’est proposée qu’aux comptes testeurs de paiement.</p>
            )}
            <label className="flex items-start gap-3 pt-1">
              <input type="checkbox" className="mt-1" checked={o.enabled} disabled={busy || (!o.enabled && !live)} onChange={(e) => void toggle(e.target.checked)} />
              <span>
                <span className="font-medium text-ink">Proposer la carte bancaire aux clients</span>
                <span className="block text-xs text-ink/50">{o.enabled ? (live ? 'Activé : proposé au paiement.' : 'Allumé, mais masqué tant que l’API n’est pas prête.') : live ? 'Désactivé.' : 'Activable une fois les identifiants Bictorys de production configurés et vérifiés.'}</span>
              </span>
            </label>
          </div>

          <div className="card space-y-3 p-4 text-sm">
            <p className="font-medium text-ink">Frais Bictorys (tarif contractuel)</p>
            <p className="text-xs text-ink/50">Pour le suivi seulement : le prix payé par le client, les commissions et les versements ne changent pas. Les frais réellement prélevés, envoyés par Bictorys, s’affichent sur chaque paiement.</p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-ink/60">Pourcentage
                <input className="input-field mt-1 w-28" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="ex. 3,5" />
              </label>
              <label className="text-xs text-ink/60">Montant fixe (FCFA)
                <input className="input-field mt-1 w-32" inputMode="numeric" value={fixed} onChange={(e) => setFixed(e.target.value)} placeholder="ex. 100" />
              </label>
              <button className="btn-outline" onClick={() => void saveFees()} disabled={busy}>{busy && <Loader2 size={15} className="animate-spin" />} Enregistrer</button>
            </div>
          </div>

          {o.funds && (
            <div className="card space-y-3 p-4 text-sm">
              <p className="font-medium text-ink">Fonds carte chez Bictorys</p>
              <p className="text-xs text-ink/50">Ces fonds ne font pas partie de la trésorerie disponible tant que Bictorys ne les a pas reversés sur le compte d’Ezial. Les versements aux vendeurs et fournisseurs et les remboursements ne partent que du solde réel des comptes Wave et Orange Money.</p>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ['Encaissé par carte', formatFCFA(o.funds.collected)],
                  [o.funds.feesEstimatedCount > 0 ? 'Frais Bictorys (dont estimés)' : 'Frais Bictorys', formatFCFA(o.funds.fees)],
                  ['Reversé à Ezial', formatFCFA(o.funds.settled)],
                  ['En attente de reversement (non disponible)', formatFCFA(o.funds.pendingSettlement)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-ink/5 p-2.5"><dt className="text-xs text-ink/50">{label}</dt><dd className="mt-0.5 font-semibold text-ink">{value}</dd></div>
                ))}
              </dl>
              <div className="flex flex-wrap items-end gap-3 border-t border-line pt-3">
                <label className="text-xs text-ink/60">Reversement reçu (FCFA)
                  <input className="input-field mt-1 w-36" inputMode="numeric" value={settleAmount} onChange={(e) => setSettleAmount(e.target.value)} />
                </label>
                <label className="text-xs text-ink/60">Date de réception
                  <input className="input-field mt-1" type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} />
                </label>
                <label className="text-xs text-ink/60">Référence du virement
                  <input className="input-field mt-1 w-44" value={settleRef} onChange={(e) => setSettleRef(e.target.value)} />
                </label>
                <button className="btn-outline" onClick={() => void saveSettlement()} disabled={busy}>Enregistrer le reversement</button>
              </div>
              {o.settlements.length > 0 && (
                <ul className="space-y-1 text-xs text-ink/55">
                  {o.settlements.slice(0, 10).map((x) => <li key={x.id}>{x.receivedOn} · {formatFCFA(x.amount)} · réf. {x.reference}</li>)}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Payés (30 j)', `${o.stats.confirmedCount} · ${formatFCFA(o.stats.confirmedAmount)}`],
              ['En attente', String(o.stats.pendingCount)],
              ['Refusés / abandonnés', String(o.stats.failedCount)],
              ['Frais réels (30 j)', formatFCFA(o.stats.actualFees)],
            ].map(([label, value]) => (
              <div key={label} className="card p-3"><p className="text-xs text-ink/50">{label}</p><p className="mt-1 text-sm font-semibold text-ink">{value}</p></div>
            ))}
          </div>

          <div className="card divide-y divide-line">
            {o.transactions.length === 0 ? (
              <p className="p-5 text-center text-sm text-ink/45">Aucun paiement par carte pour l’instant.</p>
            ) : o.transactions.map((t) => {
              const estimated = estimateCardFee(t.amount, o.feePercent, o.feeFixed);
              return (
                <div key={t.id} className="flex items-start justify-between gap-3 p-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{t.orderNumber ?? 'Commande'} · {formatFCFA(t.amount)}</p>
                    <p className="mt-0.5 text-xs text-ink/50">
                      {formatDateTime(t.createdAt)}{t.bictorysId ? <> · Bictorys <span className="font-mono">{t.bictorysId.slice(0, 13)}</span></> : null}
                      {t.fee !== null ? ` · frais ${formatFCFA(t.fee)}` : estimated !== null ? ` · frais estimés ${formatFCFA(estimated)}` : ''}
                    </p>
                    {t.failureReason && t.status !== 'confirmed' && <p className="mt-0.5 text-xs text-ink/45">{t.failureReason}</p>}
                  </div>
                  <span className={`flex-shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[t.status] ?? 'bg-ink/5 text-ink/55'}`}>{STATUS_LABELS[t.status] ?? t.status}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

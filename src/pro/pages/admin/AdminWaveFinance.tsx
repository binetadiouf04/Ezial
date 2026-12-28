import { useCallback, useEffect, useState } from 'react';
import { Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { formatFcfa, maskPhone } from '@/lib/driverWalletCore';
import {
  fetchWaveFinance, fetchWaveOperations, fetchPendingDriverMethods, waveOperationAction, settleDriverWithdrawal, reviewDriverMethod,
  requestPayoutReversal, updatePayoutRecovery,
  type WaveFinance, type WaveOperation, type WaveOpKind, type PendingDriverMethod, type StatusTotals,
} from '@/lib/supabaseWaveFinance';
import { supabase } from '@/lib/supabaseClient';

// Finances Wave : encaissements, versements vendeurs et fournisseurs, retraits livreurs, sommes à récupérer.
// Réservé à l'administration (la base impose l'accès). Aucune action ne renvoie un versement incertain.

const KIND_LABELS: Record<WaveOpKind, string> = { seller: 'Vendeur', supplier: 'Fournisseur', driver: 'Livreur', recovery: 'À récupérer' };
const STATUS_LABELS: Record<string, string> = {
  scheduled: 'Prévu', requested: 'Demandé', authorized: 'Autorisé', pending_authorization: 'À autoriser', processing: 'En cours',
  unknown: 'Incertain — vérifier', uncertain: 'Incertain — vérifier', blocked: 'Bloqué', succeeded: 'Réussi', paid: 'Payé', failed: 'Échoué',
  cancelled: 'Annulé', open: 'À récupérer', reversal_requested: 'Reversement demandé', reversal_sending: 'Reversement en cours',
  reversed: 'Reversé', reversal_failed: 'Reversement refusé', recovered: 'Récupéré', written_off: 'Abandonné',
};
const sum = (t: StatusTotals | undefined, keys: string[]) => keys.reduce((a, k) => a + (t?.[k]?.amount ?? 0), 0);

export default function AdminWaveFinance() {
  const [finance, setFinance] = useState<WaveFinance | null>(null);
  const [ops, setOps] = useState<WaveOperation[]>([]);
  const [methods, setMethods] = useState<PendingDriverMethod[]>([]);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<WaveOpKind | ''>('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const from = new Date(Date.now() - days * 86400000).toISOString();
    const [f, o, m] = await Promise.all([
      fetchWaveFinance(from, null),
      fetchWaveOperations({ kind: kind || null, status: status || null, search, from, to: null }),
      fetchPendingDriverMethods(),
    ]);
    if (f.missing) { setMissing(true); setLoading(false); return; }
    setError(f.error || o.error || m.error || '');
    setFinance(f.data); setOps(o.data ?? []); setMethods(m.data ?? []);
    setLoading(false);
  }, [kind, status, search, days]);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, fn: () => Promise<{ error: string | null }>) => {
    setBusy(key); setError('');
    const res = await fn();
    setBusy(null);
    if (res.error) setError(res.error); else await load();
  };

  const setSwitches = (seller: boolean, drivers: boolean) => {
    const s = finance?.switches;
    if (!s) return;
    const turningOn = (seller && !s.sellerPayouts) || (drivers && !s.driverWithdrawals);
    if (turningOn && !window.confirm('Activer l’envoi automatique par Wave ? De l’argent réel partira depuis le compte Wave d’Ezial.')) return;
    void run('switch', async () => {
      const { error: e } = await supabase.rpc('admin_set_wave_payout_switches', { p_seller: seller, p_drivers: drivers, p_min: s.driverMin, p_max: s.driverMax });
      return { error: e ? e.message : null };
    });
  };

  if (missing) return null;
  if (loading && !finance) return <div className="card p-6 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>;
  const s = finance?.switches;

  const tiles: [string, string][] = finance ? [
    ['Encaissé par Wave', formatFcfa(finance.collections.amount)],
    ['Frais Wave (encaissements)', formatFcfa(finance.collections.fees)],
    ['Commissions (Wave)', formatFcfa(finance.commissions)],
    ['Versé aux vendeurs', formatFcfa(sum(finance.sellers, ['succeeded']))],
    ['Versé aux fournisseurs', formatFcfa(sum(finance.suppliers, ['paid']))],
    ['Retiré par les livreurs', formatFcfa(sum(finance.drivers, ['succeeded']))],
    ['Incertains / bloqués', formatFcfa(sum(finance.sellers, ['unknown', 'blocked']) + sum(finance.suppliers, ['uncertain']) + sum(finance.drivers, ['unknown']))],
    ['À récupérer', `${formatFcfa(finance.recoveries.amount)} (${finance.recoveries.open})`],
  ] : [];

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-ink">Finances Wave</h2>
        <button type="button" className="btn-ghost" onClick={() => void load()} aria-label="Actualiser"><RefreshCw size={16} /></button>
      </div>
      {error && <p className="flex items-start gap-2 rounded-xl bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}

      {s && (
        <div className="card space-y-2 p-4 text-sm">
          <p>API Wave (versements) : <strong>{finance?.api?.ready ? 'prête' : 'non prête'}</strong>{finance?.api?.error ? ` — ${finance.api.error}` : ''}{finance?.api?.balance != null ? ` — solde ${formatFcfa(finance.api.balance)}` : ''}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-outline" disabled={busy === 'switch'} onClick={() => setSwitches(!s.sellerPayouts, s.driverWithdrawals)}>
              Versements vendeurs Wave : {s.sellerPayouts ? 'activés' : 'éteints'}
            </button>
            <button type="button" className="btn-outline" disabled={busy === 'switch'} onClick={() => setSwitches(s.sellerPayouts, !s.driverWithdrawals)}>
              Retraits livreurs automatiques : {s.driverWithdrawals ? 'activés' : 'éteints (réglés à la main)'}
            </button>
          </div>
          <p className="text-xs text-ink/50">Fournisseurs : Wave {finance?.supplierSwitches?.wave ? 'activé' : 'éteint'}, versement dès « prête » {finance?.supplierSwitches?.atReady ? 'activé' : 'éteint'}. Frais Wave payés par : {s.feesPaidBy === 'ezial' ? 'Ezial' : s.feesPaidBy}.</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {tiles.map(([l, v]) => <div key={l} className="card p-3"><p className="text-xs text-ink/50">{l}</p><p className="text-sm font-semibold text-ink">{v}</p></div>)}
      </div>

      {methods.length > 0 && (
        <div className="card space-y-2 p-4">
          <h3 className="text-sm font-semibold text-ink">Numéros de livreurs à vérifier</h3>
          {methods.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{m.driver} : {m.current ? `${maskPhone(m.current)} → ` : ''}<strong>{m.phone}</strong></span>
              <span className="flex gap-2">
                <button type="button" className="btn-primary" disabled={!!busy} onClick={() => void run(m.id, () => reviewDriverMethod(m.id, true))}>Valider</button>
                <button type="button" className="btn-outline" disabled={!!busy} onClick={() => void run(m.id, () => reviewDriverMethod(m.id, false))}>Refuser</button>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <select className="input-field" value={kind} onChange={(e) => setKind(e.target.value as WaveOpKind | '')}>
          <option value="">Tous les types</option>
          {(Object.keys(KIND_LABELS) as WaveOpKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </select>
        <select className="input-field" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input-field" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} derniers jours</option>)}
        </select>
        <input className="input-field flex-1" placeholder="Référence, identifiant Wave, boutique, livreur" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {ops.length === 0 ? <p className="card p-4 text-center text-sm text-ink/50">Aucune opération Wave sur la période.</p> : (
        <ul className="space-y-2">
          {ops.map((o) => {
            const key = `${o.kind}:${o.id}`;
            return (
              <li key={key} className="card space-y-1 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><strong>{formatFcfa(o.amount)}</strong> · {KIND_LABELS[o.kind]} · {o.beneficiary || '—'}</span>
                  <span className="text-xs font-semibold">{STATUS_LABELS[o.status] ?? o.status}</span>
                </div>
                <p className="break-all text-xs text-ink/50">
                  {new Date(o.createdAt).toLocaleString('fr-FR', { timeZone: 'Africa/Dakar' })} · {o.reference}{o.waveId ? ` · Wave ${o.waveId}` : ''}{o.fee ? ` · frais ${formatFcfa(o.fee)}` : ''}
                </p>
                {(o.error || o.blockReason) && <p className="text-xs text-burgundy">{o.blockReason || o.error}</p>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {o.kind !== 'recovery' && ['unknown', 'processing', 'uncertain'].includes(o.status) && (
                    <button type="button" className="btn-outline" disabled={!!busy} onClick={() => void run(key, () => waveOperationAction(o.kind, o.id, 'recheck'))}>Vérifier auprès de Wave</button>
                  )}
                  {((o.kind === 'seller' && o.status === 'blocked') || (o.kind === 'driver' && o.status === 'requested' && s?.driverWithdrawals)) && (
                    <button type="button" className="btn-outline" disabled={!!busy} onClick={() => void run(key, () => waveOperationAction(o.kind, o.id, 'relaunch'))}>Relancer</button>
                  )}
                  {o.kind === 'driver' && o.status === 'requested' && o.attempts === 0 && (
                    <>
                      <button type="button" className="btn-primary" disabled={!!busy} onClick={() => {
                        const ref = window.prompt('Référence du paiement fait à la main (ex. identifiant de transaction Wave) :');
                        if (ref) void run(key, () => settleDriverWithdrawal(o.id, 'paid', ref, null));
                      }}>Marquer payé</button>
                      <button type="button" className="btn-outline" disabled={!!busy} onClick={() => {
                        const note = window.prompt('Motif du refus (visible par le livreur) :');
                        if (note !== null) void run(key, () => settleDriverWithdrawal(o.id, 'refused', null, note));
                      }}>Refuser</button>
                    </>
                  )}
                  {o.kind === 'recovery' && ['open', 'reversal_failed'].includes(o.status) && (
                    <>
                      {o.waveId && <button type="button" className="btn-outline" disabled={!!busy} onClick={() => {
                        if (window.confirm('Demander à Wave de reverser ce versement (3 jours au plus, sans garantie) ?')) void run(key, () => requestPayoutReversal(o.id));
                      }}>Demander le reversement</button>}
                      <button type="button" className="btn-outline" disabled={!!busy} onClick={() => void run(key, () => updatePayoutRecovery(o.id, 'recovered', null))}>Récupéré</button>
                      <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => void run(key, () => updatePayoutRecovery(o.id, 'written_off', null))}>Abandonner</button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

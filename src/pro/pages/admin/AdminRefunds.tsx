import { useCallback, useEffect, useState } from 'react';
import { StatusChip } from '../../components/StatusChip';
import { formatDateTime, formatFCFA } from '../../data';
import {
  fetchCustomerRefunds, fetchRefundSettings, setRefundRecipient, authorizeCustomerRefund, recordManualRefund,
  cancelCustomerRefund, setRefundSwitches,
  type CustomerRefund, type CustomerRefundStatus, type RefundSettings, type ManualRefundMethod,
} from '@/lib/supabaseAdminCustomerRefunds';
import { fetchCardOverview, refundCardViaApi } from '@/lib/supabaseAdminCardPayments';
import { Loader2, AlertCircle } from 'lucide-react';

// File unique des remboursements clients (réclamation approuvée ou annulation par la boutique).
// Moyen = toujours le moyen de paiement initial de la commande. Réservé à l'administration.

type Tab = 'todo' | 'done';

const STATUS_LABELS: Record<CustomerRefundStatus, string> = {
  pending_authorization: 'En attente',
  authorized: 'Part bientôt',
  processing: 'En cours d’envoi',
  uncertain: 'Incertain',
  paid: 'Remboursé',
  failed: 'Échoué',
  cancelled: 'Annulé',
};
const TODO_STATUSES: CustomerRefundStatus[] = ['pending_authorization', 'authorized', 'processing', 'uncertain', 'failed'];
const SOURCE_LABELS: Record<string, string> = { claim: 'Réclamation', shop_cancellation: 'Annulation boutique', manual: 'Manuel' };
const PROVIDER_LABELS: Record<string, string> = { orange_money: 'Orange Money', wave: 'Wave', card: 'Carte bancaire', manual: 'Manuel' };
const METHOD_LABELS: Record<ManualRefundMethod, string> = { orange_money: 'Orange Money', wave: 'Wave', carte_bictorys: 'Carte (dashboard Bictorys)', especes: 'Espèces', virement: 'Virement', autre: 'Autre' };
const METHODS = Object.keys(METHOD_LABELS) as ManualRefundMethod[];

const errorBox = (msg: string) => (
  <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {msg}</p>
);

// ───────────────────────── Envoi automatique ─────────────────────────

// Envoi réel depuis le 30 déc. 2026 (demande de la personne) : une commande payée puis annulée est remboursée seule, 5 à 10 minutes
// après, jusqu'au plafond. Au-dessus, ou pour une réclamation : bouton « Rembourser ». Réglages et envoi vérifiés par la base.

function SettingsBlock({ settings, loading, error, onChanged }: {
  settings: RefundSettings | null; loading: boolean; error: string; onChanged: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [max, setMax] = useState('');

  useEffect(() => { if (settings) setMax(String(settings.maxAutoFcfa)); }, [settings]);

  if (loading) return <div className="card p-4 text-center"><Loader2 size={16} className="mx-auto animate-spin text-ink/30" /></div>;
  if (!settings) return error ? errorBox(error) : null;

  const apply = async (auto: boolean, orange: boolean, wave: boolean, maxFcfa: number) => {
    setSaving(true); setActionError('');
    const res = await setRefundSwitches(auto, orange, wave, maxFcfa);
    if (res.error) setActionError(res.error);
    await onChanged();
    setSaving(false);
  };
  const confirmOn = () => window.confirm('Les remboursements autorisés partiront réellement. Continuer ?');

  const toggleAuto = (next: boolean) => {
    if (next && !confirmOn()) return;
    void apply(next, next, next, settings.maxAutoFcfa);
  };
  const toggleOrange = (next: boolean) => {
    if (next && !confirmOn()) return;
    void apply(settings.autoEnabled, next, settings.waveEnabled, settings.maxAutoFcfa);
  };
  const toggleWave = (next: boolean) => {
    if (next && !confirmOn()) return;
    void apply(settings.autoEnabled, settings.orangeEnabled, next, settings.maxAutoFcfa);
  };
  const saveMax = () => {
    const n = Number(max.replace(/\s/g, ''));
    if (!Number.isFinite(n) || n < 0 || n > 500000) { setActionError('Le plafond doit être entre 0 et 500 000 FCFA.'); return; }
    void apply(settings.autoEnabled, settings.orangeEnabled, settings.waveEnabled, n);
  };

  const on = settings.autoEnabled;
  return (
    <section className={`space-y-3 rounded-lg p-4 text-sm ${on ? 'bg-burgundy/5 text-burgundy' : 'bg-amber-50 text-amber-800'}`}>
      <p><strong>Envoi automatique : {on ? 'activé' : 'désactivé'}</strong></p>
      <p>{on ? `Une commande annulée est remboursée seule en 5 à 10 minutes, jusqu’à ${formatFCFA(settings.maxAutoFcfa)}. Au-dessus, touchez « Rembourser ».` : 'Remboursez à la main, puis saisissez la référence.'}</p>
      {actionError && errorBox(actionError)}
      <div className="space-y-3 text-ink">
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={settings.autoEnabled} disabled={saving} onChange={(e) => toggleAuto(e.target.checked)} />
          <span>Envoi automatique (général)</span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={settings.orangeEnabled} disabled={saving || !settings.autoEnabled} onChange={(e) => toggleOrange(e.target.checked)} />
          <span>Orange Money</span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={settings.waveEnabled} disabled={saving || !settings.autoEnabled} onChange={(e) => toggleWave(e.target.checked)} />
          <span>Wave</span>
        </label>
        <div>
          <label htmlFor="refund-max" className="mb-1 block text-xs font-medium text-ink/60">Plafond automatique (FCFA)</label>
          <div className="flex gap-2">
            <input id="refund-max" inputMode="numeric" className="input-field max-w-[10rem]" value={max} onChange={(e) => setMax(e.target.value)} disabled={saving} />
            <button className="btn-outline" onClick={saveMax} disabled={saving || max === String(settings.maxAutoFcfa)}>Enregistrer</button>
          </div>
        </div>
      </div>
    </section>
  );
}

// ───────────────────────── Ligne de remboursement ─────────────────────────

function RefundCard({ r, onChanged, cardRefundApi, sendingOn }: { r: CustomerRefund; onChanged: () => void; cardRefundApi: boolean; sendingOn: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState<'none' | 'phone' | 'manual' | 'cancel'>('none');
  const [phone, setPhone] = useState(r.recipient_phone ?? '');
  const [method, setMethod] = useState<ManualRefundMethod>(r.payment_method === 'wave' ? 'wave' : r.payment_method === 'card' ? 'carte_bictorys' : 'orange_money');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');

  const run = async (fn: () => Promise<{ error?: string }>) => {
    setBusy(true); setError('');
    const res = await fn();
    setBusy(false);
    if (res.error) setError(res.error); else { setPanel('none'); onChanged(); }
  };
  const toggle = (p: 'phone' | 'manual' | 'cancel') => { setPanel((cur) => (cur === p ? 'none' : p)); setFormError(''); };

  const pending = r.status === 'pending_authorization';
  const canAuthorize = sendingOn && pending && r.provider !== 'manual';
  const canManual = pending || r.status === 'uncertain' || r.status === 'failed';
  const canCancel = pending || r.status === 'authorized' || r.status === 'failed';
  const who = r.customer_name || 'le client';
  const dest = r.recipient_phone ? `${who} (${r.recipient_phone})` : who;

  const authorize = () => {
    if (!window.confirm(`Envoyer ${formatFCFA(r.amount)} à ${dest} ? Remboursement réel.`)) return;
    void run(() => authorizeCustomerRefund(r.id));
  };
  const submitPhone = () => {
    if (!phone.trim()) { setFormError('Le numéro est obligatoire.'); return; }
    void run(() => setRefundRecipient(r.id, phone));
  };
  const submitManual = () => {
    if (!reference.trim()) { setFormError('La référence est obligatoire.'); return; }
    if (!window.confirm(`${formatFCFA(r.amount)} réellement remboursés à ${dest} ?`)) return;
    void run(async () => {
      const res = await recordManualRefund(r.id, method, reference);
      if (!res.error) setReference('');
      return res;
    });
  };
  const isCard = r.payment_method === 'card';
  const refundByCardApi = () => {
    if (!window.confirm(`Rembourser ${formatFCFA(r.amount)} sur la carte de ${who} via Bictorys ? Remboursement réel.`)) return;
    void run(async () => {
      const res = await refundCardViaApi(r.id);
      return res.info ? { error: res.info } : res;
    });
  };
  const submitCancel = () => {
    if (!reason.trim()) { setFormError('Le motif est obligatoire.'); return; }
    void run(async () => {
      const res = await cancelCustomerRefund(r.id, reason);
      if (!res.error) setReason('');
      return res;
    });
  };

  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{r.order_number ?? 'Commande'} · {who}</p>
          <p className="mt-0.5 text-xs text-ink/55">
            {SOURCE_LABELS[r.source] ?? r.source} · {PROVIDER_LABELS[r.payment_method ?? r.provider] ?? r.provider}
            {r.recipient_phone ? ` · ${r.recipient_phone}` : ''} · {formatDateTime(r.created_at)}
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <p className="text-base font-semibold text-ink">{formatFCFA(r.amount)}</p>
          <StatusChip status={r.status} size="md" label={STATUS_LABELS[r.status] ?? r.status} />
        </div>
      </div>

      {(r.status === 'authorized' || r.status === 'processing') && (
        <p className="rounded-lg bg-cream p-3 text-sm text-ink/70">Remboursement automatique en cours. Ne le faites pas à la main.</p>
      )}
      {r.status === 'uncertain' && (
        <p className="flex items-start gap-1.5 rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> Ne pas renvoyer : vérifiez d’abord dans l’application de paiement.
        </p>
      )}
      {r.failure_reason && <p className="text-xs text-burgundy">Motif d’échec : {r.failure_reason}</p>}
      {r.status === 'paid' && (
        <p className="text-xs text-ink/55">
          Remboursé le {formatDateTime(r.paid_at ?? r.created_at)}
          {r.manual_method ? ` · ${METHOD_LABELS[r.manual_method as ManualRefundMethod] ?? r.manual_method}` : ''}
          {r.manual_reference || r.provider_reference ? ` · réf. ${r.manual_reference || r.provider_reference}` : ''}
        </p>
      )}

      {isCard && canManual && (
        <p className="rounded-lg bg-ink/5 p-3 text-xs text-ink/65">
          Carte : remboursez sur le dashboard Bictorys, puis « Marquer comme remboursé ».
          {cardRefundApi ? ' Ou par l’API (total).' : ''}
        </p>
      )}

      {error && errorBox(error)}

      {(pending || canAuthorize || canManual || canCancel) && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {pending && <button className="btn-outline" onClick={() => toggle('phone')} disabled={busy}>Corriger le numéro</button>}
            {canAuthorize && <button className="btn-primary" onClick={authorize} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Rembourser</button>}
            {isCard && cardRefundApi && (pending || r.status === 'failed') && <button className="btn-primary" onClick={refundByCardApi} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Rembourser via Bictorys</button>}
            {canManual && <button className="btn-outline" onClick={() => toggle('manual')} disabled={busy}>Marquer comme remboursé</button>}
            {canCancel && <button className="btn-outline" onClick={() => toggle('cancel')} disabled={busy}>Annuler</button>}
          </div>

          {panel === 'phone' && pending && (
            <div className="space-y-3 rounded-lg bg-ink/5 p-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink/60">Numéro de remboursement</label>
                <input className="input-field" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              {formError && <p className="text-xs text-burgundy">{formError}</p>}
              <button className="btn-primary" onClick={submitPhone} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Enregistrer le numéro</button>
            </div>
          )}

          {panel === 'manual' && canManual && (
            <div className="space-y-3 rounded-lg bg-ink/5 p-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink/60">Moyen utilisé</label>
                <select className="input-field" value={method} onChange={(e) => setMethod(e.target.value as ManualRefundMethod)}>
                  {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink/60">Référence (obligatoire)</label>
                <input className="input-field" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ex. numéro de transaction" />
              </div>
              {formError && <p className="text-xs text-burgundy">{formError}</p>}
              <button className="btn-primary" onClick={submitManual} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Enregistrer le remboursement</button>
            </div>
          )}

          {panel === 'cancel' && canCancel && (
            <div className="space-y-3 rounded-lg bg-ink/5 p-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink/60">Motif (obligatoire)</label>
                <input className="input-field" value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              {formError && <p className="text-xs text-burgundy">{formError}</p>}
              <button className="btn-primary" onClick={submitCancel} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Confirmer l’annulation</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Page ─────────────────────────

export default function AdminRefunds() {
  const [tab, setTab] = useState<Tab>('todo');
  const [rows, setRows] = useState<CustomerRefund[]>([]);
  const [supported, setSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [settings, setSettings] = useState<RefundSettings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState('');
  const [cardRefundApi, setCardRefundApi] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const res = await fetchCustomerRefunds(null);
    setLoading(false);
    if (!res.supported) { setSupported(false); setRows([]); return; }
    setSupported(true);
    setRows(res.rows);
    if (res.error) setError(res.error);
  }, []);

  const loadSettings = useCallback(async () => {
    const res = await fetchRefundSettings();
    setSettings(res.settings ?? null);
    setSettingsError(res.error ?? '');
    setSettingsLoading(false);
  }, []);

  useEffect(() => { void load(); void loadSettings(); }, [load, loadSettings]);
  // Remboursement par l'API Bictorys : bouton affiché seulement quand l'API de remboursement est activée et prête.
  useEffect(() => {
    let alive = true;
    void fetchCardOverview().then((res) => { if (alive && res.supported && res.overview) setCardRefundApi(res.overview.apiRefund && res.overview.apiReady); });
    return () => { alive = false; };
  }, []);

  const shown = rows.filter((r) => (tab === 'todo' ? TODO_STATUSES.includes(r.status) : r.status === 'paid'));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">Remboursements</h1>
        <p className="mt-1 text-sm text-ink/55">Par le moyen de paiement initial.</p>
      </div>

      <SettingsBlock settings={settings} loading={settingsLoading} error={settingsError} onChanged={loadSettings} />

      <div className="flex gap-2">
        {([['todo', 'À rembourser'], ['done', 'Remboursés']] as [Tab, string][]).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${tab === id ? 'bg-burgundy text-white' : 'bg-white border border-line text-ink/60 hover:border-ink/20'}`}>{label}</button>
        ))}
      </div>

      {!supported && (
        <div className="card p-8 text-center"><p className="text-sm text-ink/55">Module non installé en production.</p></div>
      )}
      {error && errorBox(error)}

      {supported && (loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : shown.length === 0 ? (
        <div className="card p-10 text-center"><p className="text-sm text-ink/45">{tab === 'todo' ? 'Aucun remboursement à effectuer.' : 'Aucun remboursement effectué.'}</p></div>
      ) : (
        <div className="space-y-3">
          {shown.map((r) => <RefundCard key={`${r.id}-${r.status}-${r.recipient_phone}`} r={r} cardRefundApi={cardRefundApi} sendingOn={!!settings?.autoEnabled && (r.provider === 'wave' ? settings.waveEnabled : settings.orangeEnabled)} onChanged={() => void load()} />)}
        </div>
      ))}
    </div>
  );
}

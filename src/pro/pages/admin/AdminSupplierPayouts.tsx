import { useCallback, useEffect, useState } from 'react';
import { StatusChip } from '../../components/StatusChip';
import { formatDateTime, formatFCFA } from '../../data';
import {
  fetchSupplierPayouts, fetchSupplierPaymentSwitches, fetchSupplierIncidents, authorizeSupplierPayout,
  recordManualSupplierPayout, cancelSupplierPayout, setSupplierPaymentSwitches, createSupplierIncident, updateSupplierIncident,
  type SupplierPayout, type SupplierPayoutStatus, type SupplierPaymentSwitches, type SupplierIncident,
  type ManualPayoutMethod, type SupplierIncidentKind, type SupplierRefundStatus,
} from '@/lib/supabaseAdminSupplierPayouts';
import { fetchSupplierRequests, type SupplierRequest } from '@/lib/supabaseAdminSupplierRequests';
import { Loader2, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';

// Versements aux fournisseurs d'Ezial Boutique : interrupteurs, versements, incidents et remboursements.
// Réservé à l'administration (la base impose l'accès et les règles).

const STATUS_LABELS: Record<SupplierPayoutStatus, string> = {
  pending_authorization: 'En attente d’autorisation',
  authorized: 'Autorisé',
  processing: 'En cours d’envoi',
  uncertain: 'Résultat incertain — ne pas renvoyer',
  paid: 'Payé',
  failed: 'Échoué',
  cancelled: 'Annulé',
};
const STATUS_ORDER: SupplierPayoutStatus[] = ['pending_authorization', 'authorized', 'processing', 'uncertain', 'paid', 'failed', 'cancelled'];

const PROVIDER_LABELS: Record<string, string> = { orange_money: 'Orange Money', wave: 'Wave', manual: 'Manuel' };
const METHOD_LABELS: Record<ManualPayoutMethod, string> = { orange_money: 'Orange Money', wave: 'Wave', especes: 'Espèces', virement: 'Virement', autre: 'Autre' };
const METHODS = Object.keys(METHOD_LABELS) as ManualPayoutMethod[];

const KIND_LABELS: Record<SupplierIncidentKind, string> = {
  unavailable_after_payment: 'Indisponible après paiement',
  wrong_item: 'Mauvais article',
  defective: 'Article défectueux',
  late: 'Retard',
  other: 'Autre',
};
const KINDS = Object.keys(KIND_LABELS) as SupplierIncidentKind[];
const REFUND_LABELS: Record<SupplierRefundStatus, string> = { none: 'Aucun remboursement', to_refund: 'À rembourser', refunded: 'Remboursé' };

const EVENT_LABELS: Record<string, string> = {
  created: 'Versement créé',
  auto_authorized: 'Autorisé automatiquement',
  authorized: 'Autorisé par l\'administration',
  accepted_by_provider: 'Accepté par le fournisseur de paiement (confirmation attendue)',
  retry_before_send: 'Rien n\'est parti : nouvel essai possible',
  uncertain: 'Résultat incertain',
  uncertain_timeout: 'Aucune réponse : résultat incertain',
  paid_confirmed: 'Paiement confirmé par le fournisseur de paiement',
  paid_manual: 'Paiement manuel enregistré',
  failed: 'Échoué',
  failed_confirmed: 'Échec confirmé par le fournisseur de paiement',
  cancelled: 'Annulé',
};

const errorBox = (msg: string) => (
  <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {msg}</p>
);

// ───────────────────────── Interrupteurs ─────────────────────────

function SwitchesBlock({ switches, supported, loading, error, onChanged }: {
  switches: SupplierPaymentSwitches | null; supported: boolean; loading: boolean; error: string; onChanged: () => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');

  const apply = async (auto: boolean, wave: boolean, orange: boolean) => {
    setSaving(true); setActionError('');
    const res = await setSupplierPaymentSwitches(auto, wave, orange);
    if (res.error) setActionError(res.error);
    await onChanged();
    setSaving(false);
  };
  const confirmOn = () => window.confirm('Les versements autorisés partiront réellement. Continuer ?');

  const toggleAuto = (next: boolean) => {
    if (!switches) return;
    if (next && !confirmOn()) return;
    // Sans paiements automatiques, Wave et Orange Money sont coupés aussi.
    void apply(next, next ? switches.wavePayoutsEnabled : false, next ? switches.orangePayoutsEnabled : false);
  };
  const toggleWave = (next: boolean) => {
    if (!switches) return;
    if (next && !confirmOn()) return;
    void apply(switches.autoPaymentsEnabled, next, switches.orangePayoutsEnabled);
  };
  const toggleOrange = (next: boolean) => {
    if (!switches) return;
    if (next && !confirmOn()) return;
    void apply(switches.autoPaymentsEnabled, switches.wavePayoutsEnabled, next);
  };

  const allOff = !switches || (!switches.autoPaymentsEnabled && !switches.wavePayoutsEnabled && !switches.orangePayoutsEnabled);

  return (
    <section className="space-y-3">
      <div className={`rounded-lg p-4 text-sm ${allOff ? 'bg-amber-50 text-amber-800' : 'bg-burgundy/5 text-burgundy'}`}>
        {allOff ? (
          <>
            <p><strong>Paiements automatiques : désactivés</strong></p>
            <p className="mt-1">Aucun argent ne part tant que ces interrupteurs sont éteints : vous payez à la main puis enregistrez la référence.</p>
          </>
        ) : (
          <>
            <p><strong>Paiements automatiques : activés</strong></p>
            <p className="mt-1">Les versements autorisés partent réellement. Vérifiez chaque versement avant de l’autoriser.</p>
          </>
        )}
      </div>

      <h2 className="font-display text-xl font-semibold text-ink">Interrupteurs</h2>
      {error && errorBox(error)}
      {actionError && errorBox(actionError)}
      {loading ? (
        <div className="card p-6 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>
      ) : !supported ? (
        <div className="card p-6 text-center"><p className="text-sm text-ink/55">Le module Versements aux fournisseurs n’est pas encore installé en production.</p></div>
      ) : !switches ? (
        <div className="card p-6 text-center"><p className="text-sm text-ink/45">Réglages indisponibles.</p></div>
      ) : (
        <div className="card space-y-4 p-4">
          <label className="flex items-start gap-3 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={switches.autoPaymentsEnabled} disabled={saving} onChange={(e) => toggleAuto(e.target.checked)} />
            <span>Paiements automatiques<span className="block text-xs text-ink/45">Interrupteur général : sans lui, aucun envoi automatique n’est possible.</span></span>
          </label>
          <label className="flex items-start gap-3 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={switches.wavePayoutsEnabled} disabled={saving || !switches.autoPaymentsEnabled} onChange={(e) => toggleWave(e.target.checked)} />
            <span>Versements Wave<span className="block text-xs text-ink/45">Possible seulement si les paiements automatiques sont activés.</span></span>
          </label>
          <label className="flex items-start gap-3 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={switches.orangePayoutsEnabled} disabled={saving || !switches.autoPaymentsEnabled} onChange={(e) => toggleOrange(e.target.checked)} />
            <span>Versements Orange Money<span className="block text-xs text-ink/45">Possible seulement si les paiements automatiques sont activés.</span></span>
          </label>
          <p className="border-t border-line pt-3 text-xs text-ink/55">Wave : documentation officielle non reçue, l’envoi automatique Wave reste indisponible.</p>
        </div>
      )}
    </section>
  );
}

// ───────────────────────── Versements ─────────────────────────

function PayoutCard({ p, onChanged }: { p: SupplierPayout; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [method, setMethod] = useState<ManualPayoutMethod>('orange_money');
  const [reference, setReference] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');

  const run = async (fn: () => Promise<{ error?: string }>) => {
    setBusy(true); setError('');
    const res = await fn();
    setBusy(false);
    if (res.error) setError(res.error); else onChanged();
  };

  const who = p.beneficiary_name || p.supplier_name || 'le fournisseur';
  const canAuthorize = p.status === 'pending_authorization' && p.provider !== 'manual';
  const canManual = p.status === 'pending_authorization' || p.status === 'uncertain' || p.status === 'failed';
  const canCancel = p.status === 'pending_authorization' || p.status === 'authorized' || p.status === 'failed';

  const authorize = () => {
    if (!window.confirm(`Autoriser l’envoi automatique de ${formatFCFA(p.amount)} à ${who} ? Les versements autorisés partiront réellement.`)) return;
    void run(() => authorizeSupplierPayout(p.id));
  };
  const submitManual = () => {
    if (!reference.trim()) { setFormError('La référence du paiement est obligatoire.'); return; }
    setFormError('');
    if (!window.confirm(`Confirmez-vous avoir réellement payé ${formatFCFA(p.amount)} à ${who} ?`)) return;
    void run(async () => {
      const res = await recordManualSupplierPayout(p.id, method, reference);
      if (!res.error) { setManualOpen(false); setReference(''); }
      return res;
    });
  };
  const submitCancel = () => {
    if (!reason.trim()) { setFormError('Le motif d’annulation est obligatoire.'); return; }
    setFormError('');
    void run(async () => {
      const res = await cancelSupplierPayout(p.id, reason);
      if (!res.error) { setCancelOpen(false); setReason(''); }
      return res;
    });
  };

  return (
    <div className="card p-4">
      <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen((o) => !o)}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{p.supplier_name || 'Fournisseur inconnu'} · {formatFCFA(p.amount)}</p>
          <p className="mt-0.5 text-xs text-ink/45">
            {p.request_reference ? `Demande ${p.request_reference} · ` : ''}{PROVIDER_LABELS[p.provider] ?? p.provider} · {p.mode === 'automatic' ? 'Automatique' : 'Manuel'} · Créé le {formatDateTime(p.created_at)}
          </p>
        </div>
        <StatusChip status={p.status} size="md" label={STATUS_LABELS[p.status] ?? p.status} />
        {open ? <ChevronUp size={16} className="text-ink/40" /> : <ChevronDown size={16} className="text-ink/40" />}
      </button>

      {p.status === 'uncertain' && (
        <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> Ne pas renvoyer : vérifiez dans l’application de paiement avant toute action
        </p>
      )}

      {open && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="space-y-0.5 text-xs text-ink/55">
            {p.reference && <p>Référence du versement : {p.reference}</p>}
            {p.beneficiary_name && <p>Bénéficiaire : {p.beneficiary_name}</p>}
            {p.recipient_phone && <p>Téléphone : {p.recipient_phone}</p>}
            {p.authorized_at && <p>Autorisé le {formatDateTime(p.authorized_at)}</p>}
            {p.sent_at && <p>Envoyé le {formatDateTime(p.sent_at)}</p>}
            {p.paid_at && <p>Payé le {formatDateTime(p.paid_at)}</p>}
            {p.provider_reference && <p>Référence opérateur : {p.provider_reference}</p>}
            {p.manual_method && <p>Paiement manuel : {METHOD_LABELS[p.manual_method as ManualPayoutMethod] ?? p.manual_method}{p.manual_reference ? ` · ${p.manual_reference}` : ''}</p>}
            {p.attempts > 0 && <p>Tentatives : {p.attempts}</p>}
            {p.failure_reason && <p className="text-burgundy">Motif d’échec : {p.failure_reason}</p>}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-ink/60">Historique</p>
            {p.events.length === 0 ? <p className="text-xs text-ink/45">Aucun événement.</p> : (
              <ul className="space-y-1 text-xs text-ink/70">
                {p.events.map((e, i) => (
                  <li key={i}><span className="text-ink/45">{formatDateTime(e.at)}</span> · {EVENT_LABELS[e.event] ?? e.event}{e.detail ? ` — ${e.detail}` : ''}</li>
                ))}
              </ul>
            )}
          </div>

          {error && errorBox(error)}

          {(canAuthorize || canManual || canCancel) && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {canAuthorize && <button className="btn-primary" onClick={authorize} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Autoriser l’envoi automatique</button>}
                {canManual && <button className="btn-outline" onClick={() => { setManualOpen((o) => !o); setCancelOpen(false); setFormError(''); }} disabled={busy}>Enregistrer le paiement manuel</button>}
                {canCancel && <button className="btn-outline" onClick={() => { setCancelOpen((o) => !o); setManualOpen(false); setFormError(''); }} disabled={busy}>Annuler</button>}
              </div>

              {manualOpen && canManual && (
                <div className="space-y-3 rounded-lg bg-ink/5 p-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink/60">Moyen de paiement utilisé</label>
                    <select className="input-field" value={method} onChange={(e) => setMethod(e.target.value as ManualPayoutMethod)}>
                      {METHODS.map((m) => <option key={m} value={m}>{METHOD_LABELS[m]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink/60">Référence du paiement (obligatoire)</label>
                    <input className="input-field" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Ex. numéro de transaction" />
                  </div>
                  {formError && <p className="text-xs text-burgundy">{formError}</p>}
                  <button className="btn-primary" onClick={submitManual} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Enregistrer le paiement</button>
                </div>
              )}

              {cancelOpen && canCancel && (
                <div className="space-y-3 rounded-lg bg-ink/5 p-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-ink/60">Motif de l’annulation (obligatoire)</label>
                    <input className="input-field" value={reason} onChange={(e) => setReason(e.target.value)} />
                  </div>
                  {formError && <p className="text-xs text-burgundy">{formError}</p>}
                  <button className="btn-primary" onClick={submitCancel} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Confirmer l’annulation</button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Incidents ─────────────────────────

function IncidentCard({ i, onChanged }: { i: SupplierIncident; onChanged: () => void }) {
  const [refundStatus, setRefundStatus] = useState<SupplierRefundStatus>(i.refund_status);
  const [reference, setReference] = useState(i.refund_reference ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async (resolve: boolean) => {
    if (refundStatus === 'refunded' && !reference.trim()) { setError('La référence du remboursement est obligatoire.'); return; }
    setBusy(true); setError('');
    const res = await updateSupplierIncident(i.id, refundStatus, reference, resolve);
    setBusy(false);
    if (res.error) setError(res.error); else onChanged();
  };

  const resolved = i.status === 'resolved';

  return (
    <div className="card space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{KIND_LABELS[i.kind as SupplierIncidentKind] ?? i.kind} · {formatFCFA(i.amount)}</p>
          <p className="mt-0.5 text-xs text-ink/45">{i.supplier_name || 'Fournisseur inconnu'}{i.request_reference ? ` · Demande ${i.request_reference}` : ''} · {formatDateTime(i.created_at)}</p>
        </div>
        <span className="text-xs text-ink/55">{resolved ? 'Résolu' : 'Ouvert'}</span>
      </div>
      {i.note && <p className="whitespace-pre-wrap rounded-lg bg-ink/5 p-3 text-sm text-ink/80">{i.note}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-ink/60">Remboursement</label>
          <select className="input-field" value={refundStatus} onChange={(e) => setRefundStatus(e.target.value as SupplierRefundStatus)} disabled={busy}>
            {(Object.keys(REFUND_LABELS) as SupplierRefundStatus[]).map((s) => <option key={s} value={s}>{REFUND_LABELS[s]}</option>)}
          </select>
        </div>
        {refundStatus === 'refunded' && (
          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink/60">Référence du remboursement (obligatoire)</label>
            <input className="input-field" value={reference} onChange={(e) => setReference(e.target.value)} disabled={busy} />
          </div>
        )}
      </div>
      {error && errorBox(error)}
      <div className="flex flex-wrap gap-2">
        <button className="btn-outline" onClick={() => void save(false)} disabled={busy}>{busy && <Loader2 size={14} className="animate-spin" />} Mettre à jour le remboursement</button>
        {!resolved && <button className="btn-outline" onClick={() => void save(true)} disabled={busy}>Marquer comme résolu</button>}
      </div>
    </div>
  );
}

function IncidentForm({ requests, onCreated }: { requests: SupplierRequest[]; onCreated: () => void }) {
  const [requestId, setRequestId] = useState('');
  const [kind, setKind] = useState<SupplierIncidentKind>('unavailable_after_payment');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const n = Number(amount);
    if (!requestId) { setError('Choisissez la demande concernée.'); return; }
    if (!amount || !Number.isInteger(n) || n < 0) { setError('Indiquez un montant entier en FCFA.'); return; }
    if (!note.trim()) { setError('Décrivez brièvement l’incident.'); return; }
    setBusy(true); setError('');
    const res = await createSupplierIncident(requestId, kind, n, note);
    setBusy(false);
    if (res.error) { setError(res.error); return; }
    setRequestId(''); setAmount(''); setNote('');
    onCreated();
  };

  return (
    <div className="card space-y-3 p-4">
      <p className="text-sm font-semibold text-ink">Déclarer un incident</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-ink/60">Demande fournisseur</label>
          <select className="input-field" value={requestId} onChange={(e) => setRequestId(e.target.value)}>
            <option value="">Choisir une demande</option>
            {requests.map((r) => <option key={r.id} value={r.id}>{r.reference ?? r.id.slice(0, 8)} · {r.supplier_name ?? 'Fournisseur inconnu'}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-ink/60">Type d’incident</label>
          <select className="input-field" value={kind} onChange={(e) => setKind(e.target.value as SupplierIncidentKind)}>
            {KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-ink/60">Montant concerné (FCFA)</label>
          <input className="input-field" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-ink/60">Note</label>
        <textarea className="input-field" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {error && errorBox(error)}
      <button className="btn-primary" onClick={() => void submit()} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Créer l’incident</button>
    </div>
  );
}

// ───────────────────────── Page ─────────────────────────

export default function AdminSupplierPayouts() {
  const [rows, setRows] = useState<SupplierPayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<SupplierPayoutStatus | ''>('');
  const [switches, setSwitches] = useState<SupplierPaymentSwitches | null>(null);
  const [switchesLoading, setSwitchesLoading] = useState(true);
  const [switchesSupported, setSwitchesSupported] = useState(true);
  const [switchesError, setSwitchesError] = useState('');
  const [incidents, setIncidents] = useState<SupplierIncident[]>([]);
  const [incidentsError, setIncidentsError] = useState('');
  const [requests, setRequests] = useState<SupplierRequest[]>([]);

  const loadSwitches = useCallback(async () => {
    const res = await fetchSupplierPaymentSwitches();
    if (!res.supported) setSwitchesSupported(false);
    else { setSwitches(res.switches ?? null); setSwitchesError(res.error ?? ''); }
    setSwitchesLoading(false);
  }, []);

  const loadIncidents = useCallback(async () => {
    const res = await fetchSupplierIncidents();
    setIncidents(res.rows); setIncidentsError(res.error ?? '');
  }, []);

  const load = useCallback(async () => {
    const res = await fetchSupplierPayouts(status || null);
    if (!res.supported) setSupported(false);
    else { setRows(res.rows); setError(res.error ?? ''); }
    setLoading(false);
  }, [status]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void loadSwitches();
    void loadIncidents();
    void fetchSupplierRequests(null).then((r) => { if (r.supported) setRequests(r.rows); });
  }, [loadSwitches, loadIncidents]);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold text-ink">Versements aux fournisseurs</h1>
      <p className="text-sm text-ink/55">Les sommes à verser aux fournisseurs d’Ezial Boutique après chaque commande. Ces informations ne sont jamais visibles par les clients.</p>

      <SwitchesBlock switches={switches} supported={switchesSupported} loading={switchesLoading} error={switchesError} onChanged={loadSwitches} />

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-xl font-semibold text-ink">Versements</h2>
          <select className="input-field !w-auto" value={status} onChange={(e) => setStatus(e.target.value as SupplierPayoutStatus | '')} aria-label="Filtrer par statut">
            <option value="">Tous les statuts</option>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </div>
        {error && errorBox(error)}
        {loading ? (
          <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
        ) : !supported ? (
          <div className="card p-8 text-center"><p className="text-sm text-ink/55">Le module Versements aux fournisseurs n’est pas encore installé en production.</p></div>
        ) : rows.length === 0 ? (
          <div className="card p-8 text-center"><p className="text-sm text-ink/45">Aucun versement{status ? ' avec ce statut' : ''}.</p></div>
        ) : rows.map((p) => <PayoutCard key={p.id} p={p} onChanged={() => void load()} />)}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold text-ink">Incidents et remboursements fournisseurs</h2>
        {incidentsError && errorBox(incidentsError)}
        <IncidentForm requests={requests} onCreated={() => void loadIncidents()} />
        {incidents.length === 0 ? (
          <div className="card p-6 text-center"><p className="text-sm text-ink/45">Aucun incident.</p></div>
        ) : incidents.map((i) => <IncidentCard key={`${i.id}-${i.refund_status}-${i.status}`} i={i} onChanged={() => void loadIncidents()} />)}
      </section>
    </div>
  );
}

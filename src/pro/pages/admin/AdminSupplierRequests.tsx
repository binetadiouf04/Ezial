import { useCallback, useEffect, useState } from 'react';
import { StatusChip } from '../../components/StatusChip';
import { formatDateTime } from '../../data';
import {
  fetchSupplierRequests, fetchOpenAlerts, fetchSupplierAutomation, markSupplierRequestContacted, confirmSupplierRequest,
  markSupplierRequestUnavailable, resolveSupplierAlert, setSupplierAutomation,
  type SupplierRequest, type SupplierRequestStatus, type SupplierAlert, type SupplierAutomationSettings,
} from '@/lib/supabaseAdminSupplierRequests';
import { telLink } from '@/lib/supplierCore';
import { Loader2, AlertCircle, Phone, ChevronDown, ChevronUp, CheckCircle2 } from 'lucide-react';

// Demandes de disponibilité envoyées aux fournisseurs d'Ezial Boutique, alertes à traiter et interrupteurs
// de l'automatisation WhatsApp. Réservé à l'administration (la base impose l'accès).

const STATUS_LABELS: Record<SupplierRequestStatus, string> = {
  to_send: 'À envoyer',
  awaiting_reply: 'En attente de réponse',
  confirmed: 'Confirmée',
  unavailable: 'Indisponible',
  needs_review: 'À vérifier',
  no_reply: 'Sans réponse',
  cancelled: 'Annulée',
};
const STATUS_ORDER: SupplierRequestStatus[] = ['to_send', 'awaiting_reply', 'needs_review', 'no_reply', 'confirmed', 'unavailable', 'cancelled'];

const ALERT_LABELS: Record<string, string> = {
  supplier_no_reply: 'Fournisseur sans réponse',
  supplier_ambiguous_reply: 'Réponse à vérifier',
  supplier_unavailable: 'Produit indisponible',
  supplier_unknown_sender: 'Message d’un numéro inconnu',
  supplier_send_failed: 'Envoi WhatsApp échoué',
};

const AVAILABILITY_LABELS: Record<string, string> = { available: 'Disponible', unavailable: 'Indisponible', unknown: 'À confirmer', pending: 'À confirmer' };
const availabilityLabel = (v: string | null) => (v ? AVAILABILITY_LABELS[v] ?? v : 'À confirmer');

function elapsed(minutes: number | null | undefined): string | null {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) return null;
  const m = Math.max(0, Math.round(Number(minutes)));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

function CallButton({ phone }: { phone: string | null | undefined }) {
  const tel = phone ? telLink(phone) : null;
  if (!tel) return null;
  return <a href={tel} className="btn-outline !px-3 !py-2"><Phone size={14} /> Appeler</a>;
}

// ───────────────────────── Alertes ─────────────────────────

function AlertsBlock({ alerts, error, onResolved }: { alerts: SupplierAlert[]; error: string; onResolved: () => void }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  const resolve = async (id: string) => {
    setBusyId(id); setActionError('');
    const res = await resolveSupplierAlert(id);
    setBusyId(null);
    if (res.error) setActionError(res.error); else onResolved();
  };

  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold text-ink">Alertes à traiter</h2>
      {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      {actionError && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {actionError}</p>}
      {alerts.length === 0 ? (
        <div className="card p-6 text-center"><p className="text-sm text-ink/45">Aucune alerte à traiter.</p></div>
      ) : alerts.map((a) => {
        const p = a.payload;
        const time = elapsed(p.elapsedMinutes);
        return (
          <div key={a.id} className="card space-y-2 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">{ALERT_LABELS[a.kind] ?? 'Alerte'}</p>
                <p className="mt-0.5 text-xs text-ink/55">{p.supplierName || 'Fournisseur inconnu'}{p.phone ? ` · ${p.phone}` : ''}</p>
              </div>
              <CallButton phone={p.phone} />
            </div>
            {p.reference && <p className="text-xs text-ink/55">Référence : {p.reference}</p>}
            {p.products && p.products.length > 0 && (
              <ul className="text-xs text-ink/70">
                {p.products.map((pr, i) => <li key={i}>{pr.quantity} × {pr.name}</li>)}
              </ul>
            )}
            <div className="space-y-0.5 text-xs text-ink/45">
              {p.firstSentAt && <p>Premier envoi : {formatDateTime(p.firstSentAt)}</p>}
              {p.reminderSentAt && <p>Rappel : {formatDateTime(p.reminderSentAt)}</p>}
              {time && <p>Temps écoulé : {time}</p>}
              <p>Alerte du {formatDateTime(a.createdAt)}</p>
            </div>
            {p.text && <p className="whitespace-pre-wrap rounded-lg bg-ink/5 p-3 text-sm text-ink/80">{p.text}</p>}
            {p.error && <p className="text-xs text-burgundy">Erreur : {p.error}</p>}
            <button className="btn-outline !px-4 !py-2" onClick={() => void resolve(a.id)} disabled={busyId === a.id}>
              {busyId === a.id ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Marquer comme traitée
            </button>
          </div>
        );
      })}
    </section>
  );
}

// ───────────────────────── Interrupteurs ─────────────────────────

function SwitchesBlock() {
  const [loading, setLoading] = useState(true);
  const [supported, setSupported] = useState(true);
  const [settings, setSettings] = useState<SupplierAutomationSettings | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchSupplierAutomation();
    if (!res.supported) setSupported(false);
    else { setSettings(res.settings ?? null); setError(res.error ?? ''); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const apply = async (whatsapp: boolean, reminders: boolean) => {
    setSaving(true); setError('');
    const res = await setSupplierAutomation(whatsapp, reminders);
    if (res.error) setError(res.error);
    await load();
    setSaving(false);
  };

  const toggleWhatsapp = (next: boolean) => {
    if (!settings) return;
    if (next && !window.confirm('Activer l’envoi automatique des demandes aux fournisseurs par WhatsApp ?')) return;
    // Sans envoi, le rappel n'a pas lieu d'être : on le coupe aussi.
    void apply(next, next ? settings.remindersEnabled : false);
  };
  const toggleReminders = (next: boolean) => {
    if (!settings) return;
    if (next && !window.confirm('Activer le rappel automatique aux fournisseurs après 2 h sans réponse ?')) return;
    void apply(settings.whatsappEnabled, next);
  };

  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl font-semibold text-ink">Interrupteurs</h2>
      {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      {loading ? (
        <div className="card p-6 text-center"><Loader2 size={18} className="mx-auto animate-spin text-ink/30" /></div>
      ) : !supported ? (
        <div className="card p-6 text-center"><p className="text-sm text-ink/55">Le module Demandes aux fournisseurs n’est pas encore installé en production.</p></div>
      ) : !settings ? (
        <div className="card p-6 text-center"><p className="text-sm text-ink/45">Réglages indisponibles.</p></div>
      ) : (
        <div className="card space-y-4 p-4">
          {!settings.providerReady && (
            <p className="flex items-start gap-1.5 rounded-lg bg-amber-50 p-3 text-sm text-amber-700">
              <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> WhatsApp n’est pas encore configuré : l’activation n’enverra rien tant que le fournisseur de messagerie n’est pas prêt.
            </p>
          )}
          <label className="flex items-start gap-3 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={settings.whatsappEnabled} disabled={saving} onChange={(e) => toggleWhatsapp(e.target.checked)} />
            <span>Envoi automatique WhatsApp<span className="block text-xs text-ink/45">Les demandes de disponibilité partent seules vers les fournisseurs.</span></span>
          </label>
          <label className="flex items-start gap-3 text-sm text-ink">
            <input type="checkbox" className="mt-1" checked={settings.remindersEnabled} disabled={saving || !settings.whatsappEnabled} onChange={(e) => toggleReminders(e.target.checked)} />
            <span>Rappel à 2 h<span className="block text-xs text-ink/45">Possible seulement si l’envoi automatique est activé.</span></span>
          </label>
          <div className="space-y-1 border-t border-line pt-3 text-sm text-ink/70">
            <p>Paiements automatiques : {settings.autoPaymentsEnabled ? 'activé' : 'désactivé'} — phase paiements</p>
            <p>Versements Wave : {settings.wavePayoutsEnabled ? 'activé' : 'désactivé'} — phase paiements</p>
            <p>Versements Orange Money : {settings.orangePayoutsEnabled ? 'activé' : 'désactivé'} — phase paiements</p>
          </div>
          {(settings.lastDispatchAt || settings.lastDispatchError) && (
            <div className="space-y-0.5 text-xs text-ink/45">
              {settings.lastDispatchAt && <p>Dernier envoi : {formatDateTime(settings.lastDispatchAt)}</p>}
              {settings.lastDispatchError && <p className="text-burgundy">Dernière erreur d’envoi : {settings.lastDispatchError}</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ───────────────────────── Demandes ─────────────────────────

function RequestCard({ r, onChanged }: { r: SupplierRequest; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [slotText, setSlotText] = useState('');
  const [slotStart, setSlotStart] = useState('');
  const [slotError, setSlotError] = useState('');

  const run = async (fn: () => Promise<{ error?: string }>) => {
    setBusy(true); setError('');
    const res = await fn();
    setBusy(false);
    if (res.error) setError(res.error); else onChanged();
  };

  const confirm = () => {
    if (!slotText.trim()) { setSlotError('Indiquez le créneau de retrait annoncé par le fournisseur.'); return; }
    setSlotError('');
    const start = slotStart ? new Date(slotStart) : null;
    void run(() => confirmSupplierRequest(r.id, slotText, start && !Number.isNaN(start.getTime()) ? start.toISOString() : null));
  };

  const closed = r.status === 'confirmed' || r.status === 'unavailable' || r.status === 'cancelled';

  return (
    <div className="card p-4">
      <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen((o) => !o)}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">{r.supplier_name || 'Fournisseur inconnu'}</p>
          <p className="mt-0.5 text-xs text-ink/45">{r.reference ? `${r.reference} · ` : ''}Créée le {formatDateTime(r.created_at)}</p>
          {r.slot_text && <p className="mt-1 text-xs text-ink/55">Créneau : {r.slot_text}</p>}
        </div>
        <StatusChip status={r.status} size="md" label={STATUS_LABELS[r.status] ?? r.status} />
        {open ? <ChevronUp size={16} className="text-ink/40" /> : <ChevronDown size={16} className="text-ink/40" />}
      </button>

      {open && (
        <div className="mt-4 space-y-4 border-t border-line pt-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-ink/55">
            {r.phone && <span>{r.phone}</span>}
            <CallButton phone={r.phone} />
            {r.contact_mode && <span>Contact : {r.contact_mode === 'whatsapp' ? 'WhatsApp' : 'manuel'}</span>}
          </div>
          <div className="space-y-0.5 text-xs text-ink/45">
            {r.first_sent_at && <p>Premier envoi : {formatDateTime(r.first_sent_at)}</p>}
            {r.reminder_sent_at && <p>Rappel : {formatDateTime(r.reminder_sent_at)}</p>}
            {r.last_reply_at && <p>Dernière réponse : {formatDateTime(r.last_reply_at)}</p>}
            {r.confirmed_at && <p>Confirmée le {formatDateTime(r.confirmed_at)}</p>}
            {r.slot_start && <p>Créneau prévu : {formatDateTime(r.slot_start)}</p>}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-ink/60">Produits</p>
            {r.lines.length === 0 ? <p className="text-xs text-ink/45">Aucun produit.</p> : (
              <ul className="space-y-1 text-sm text-ink/80">
                {r.lines.map((l, i) => <li key={i} className="flex justify-between gap-3"><span>{l.quantity} × {l.name}</span><span className="text-xs text-ink/55">{availabilityLabel(l.availability)}</span></li>)}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1.5 text-xs font-medium text-ink/60">Messages</p>
            {r.messages.length === 0 ? <p className="text-xs text-ink/45">Aucun message échangé.</p> : (
              <div className="space-y-2">
                {r.messages.map((m, i) => (
                  <div key={i} className={`rounded-lg p-3 text-sm ${m.direction === 'in' || m.direction === 'inbound' ? 'bg-ink/5 text-ink/80' : 'bg-burgundy/5 text-ink/80'}`}>
                    <p className="mb-1 text-xs text-ink/45">{m.direction === 'in' || m.direction === 'inbound' ? 'Reçu' : 'Envoyé'} · {formatDateTime(m.at)}{m.kind ? ` · ${m.kind}` : ''}</p>
                    {m.body && <p className="whitespace-pre-wrap">{m.body}</p>}
                    {m.interpretation && <p className="mt-1 text-xs text-ink/55">Interprétation : {m.interpretation}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}

          {!closed && (
            <div className="space-y-3">
              <button className="btn-outline" onClick={() => void run(() => markSupplierRequestContacted(r.id))} disabled={busy}>J’ai contacté le fournisseur</button>
              <div className="space-y-3 rounded-lg bg-ink/5 p-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink/60">Créneau de retrait</label>
                  <input className="input-field" placeholder="Ex. Demain entre 10 h et 12 h" value={slotText} onChange={(e) => setSlotText(e.target.value)} />
                  {slotError && <p className="mt-1 text-xs text-burgundy">{slotError}</p>}
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-ink/60">Date et heure (facultatif)</label>
                  <input type="datetime-local" className="input-field" value={slotStart} onChange={(e) => setSlotStart(e.target.value)} />
                </div>
                <button className="btn-primary" onClick={confirm} disabled={busy}>{busy && <Loader2 size={16} className="animate-spin" />} Confirmer disponibilité + créneau</button>
              </div>
              <button className="btn-outline" onClick={() => void run(() => markSupplierRequestUnavailable(r.id))} disabled={busy}>Produit indisponible</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AdminSupplierRequests() {
  const [rows, setRows] = useState<SupplierRequest[]>([]);
  const [alerts, setAlerts] = useState<SupplierAlert[]>([]);
  const [alertsError, setAlertsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<SupplierRequestStatus | ''>('');

  const load = useCallback(async () => {
    const [reqs, al] = await Promise.all([fetchSupplierRequests(status || null), fetchOpenAlerts()]);
    if (!reqs.supported) setSupported(false);
    else { setRows(reqs.rows); setError(reqs.error ?? ''); }
    setAlerts(al.rows); setAlertsError(al.error ?? '');
    setLoading(false);
  }, [status]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold text-ink">Demandes aux fournisseurs</h1>
      <p className="text-sm text-ink/55">Les demandes de disponibilité envoyées aux fournisseurs d’Ezial Boutique pour les commandes en cours. Ces informations ne sont jamais visibles par les clients.</p>

      {loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : !supported ? (
        <div className="card p-8 text-center"><p className="text-sm text-ink/55">Le module Demandes aux fournisseurs n’est pas encore installé en production.</p></div>
      ) : (
        <>
          <AlertsBlock alerts={alerts} error={alertsError} onResolved={() => void load()} />
          <SwitchesBlock />
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-semibold text-ink">Demandes</h2>
              <select className="input-field !w-auto" value={status} onChange={(e) => setStatus(e.target.value as SupplierRequestStatus | '')} aria-label="Filtrer par statut">
                <option value="">Tous les statuts</option>
                {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </div>
            {error && <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {error}</p>}
            {rows.length === 0 ? (
              <div className="card p-8 text-center"><p className="text-sm text-ink/45">Aucune demande{status ? ' avec ce statut' : ''}.</p></div>
            ) : rows.map((r) => <RequestCard key={r.id} r={r} onChanged={() => void load()} />)}
          </section>
        </>
      )}
    </div>
  );
}

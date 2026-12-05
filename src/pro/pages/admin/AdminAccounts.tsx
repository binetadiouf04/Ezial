import { useState, useEffect, useCallback } from 'react';
import { fetchOpsAccess, inviteOps, cancelOpsInvitation, revokeOpsAccess, type OpsInvitation, type OpsAccess } from '@/lib/supabaseOps';
import ConfirmDialog from '../../components/blog/ConfirmDialog';
import { Send, Loader2, AlertCircle, Check, Mail, UserCheck, Info, Clock } from 'lucide-react';

// « Administrateurs » : réservé au compte principal (garde dans AdminLayout ; la base refuse de toute façon
// owner_ops_* et ops-invite à tout autre compte). Invite une personne « opérations » qui n'accède qu'aux
// tickets de livraison, annule une invitation, retire un accès (effet immédiat côté serveur).

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function formatDateTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

type Confirm =
  | { kind: 'cancel'; invitation: OpsInvitation }
  | { kind: 'revoke'; access: OpsAccess };

export default function AdminAccounts() {
  const [invitations, setInvitations] = useState<OpsInvitation[]>([]);
  const [active, setActive] = useState<OpsAccess[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [inviteResult, setInviteResult] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);

  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    setLoadError('');
    const result = await fetchOpsAccess();
    if ('error' in result) setLoadError(result.error);
    else { setInvitations(result.invitations); setActive(result.active); }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const handleInvite = async () => {
    const value = email.trim().toLowerCase();
    setInviteResult(null);
    if (!EMAIL_PATTERN.test(value)) { setInviteError('Saisissez une adresse courriel valide.'); return; }
    setInviteError('');
    setSending(true);
    const result = await inviteOps(value);
    setSending(false);
    if (result.error) { setInviteError(result.error); return; }
    if (result.mode === 'invite') {
      setInviteResult({ tone: 'success', text: `Invitation envoyée à ${value} : la personne reçoit un lien pour choisir son mot de passe, puis se connecte à Ezial Pro.` });
    } else if (result.mode === 'login_link') {
      setInviteResult({ tone: 'success', text: `${value} a déjà un compte : un lien de connexion lui a été envoyé ; son accès s’active à sa connexion.` });
    } else {
      setInviteResult({ tone: 'warning', text: result.warning ?? `Invitation enregistrée pour ${value}.` });
    }
    setEmail('');
    void load();
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setBusy(true);
    setActionError('');
    const result = confirm.kind === 'cancel'
      ? await cancelOpsInvitation(confirm.invitation.id)
      : await revokeOpsAccess(confirm.access.userId);
    setBusy(false);
    setConfirm(null);
    if (result.error) { setActionError(result.error); return; }
    void load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-ink">Administrateurs</h1>
        <p className="mt-1 text-sm text-ink/55">Invitez une personne pour vous aider sur les livraisons, et gérez ses accès.</p>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-beige bg-cream/60 p-4 text-sm text-ink/70">
        <Info size={17} className="mt-0.5 flex-shrink-0 text-burgundy" />
        <p>
          La personne invitée n’accède qu’aux <strong className="font-semibold text-ink">tickets de livraison</strong> : consulter les tickets,
          imprimer l’étiquette et mettre à jour le statut selon les étapes prévues. Les comptes, les fournisseurs, les finances
          et les paramètres restent réservés au compte principal.
        </p>
      </div>

      {/* Invitation */}
      <section className="card p-4 sm:p-5">
        <h2 className="font-display text-lg font-semibold text-ink">Inviter une personne</h2>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label htmlFor="ops-invite-email" className="sr-only">Adresse courriel</label>
          <input
            id="ops-invite-email"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoCapitalize="none"
            className="input-field flex-1"
            placeholder="adresse@exemple.com"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setInviteError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !sending) void handleInvite(); }}
          />
          <button onClick={() => void handleInvite()} disabled={sending} className="btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
            {sending ? <><Loader2 size={16} className="animate-spin" /> Envoi...</> : <><Send size={16} /> Envoyer l’invitation</>}
          </button>
        </div>
        {inviteError && <p className="mt-3 flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" /> {inviteError}</p>}
        {inviteResult && (
          <p className={`mt-3 flex items-start gap-1.5 rounded-lg p-3 text-sm ${inviteResult.tone === 'success' ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-800'}`}>
            {inviteResult.tone === 'success' ? <Check size={15} className="mt-0.5 flex-shrink-0" /> : <AlertCircle size={15} className="mt-0.5 flex-shrink-0" />}
            {inviteResult.text}
          </p>
        )}
      </section>

      {loadError && (
        <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {loadError}
        </p>
      )}
      {actionError && (
        <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {actionError}
        </p>
      )}

      {loading ? (
        <div className="card p-10 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>
      ) : (
        <>
          {/* Invitations en attente */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-ink">Invitations en attente</h2>
            {invitations.length === 0 ? (
              <div className="card p-5 text-center"><p className="text-sm text-ink/45">Aucune invitation en attente.</p></div>
            ) : invitations.map((inv) => (
              <div key={inv.id} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-amber-50">
                    <Mail size={18} className="text-amber-700" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{inv.email}</p>
                    <p className="mt-0.5 text-xs text-ink/45">Invitée le {formatDateTime(inv.createdAt)}</p>
                  </div>
                </div>
                <button onClick={() => setConfirm({ kind: 'cancel', invitation: inv })} className="btn-outline px-4 py-2 text-sm">Annuler</button>
              </div>
            ))}
          </section>

          {/* Accès actifs */}
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-ink">Accès actifs</h2>
            {active.length === 0 ? (
              <div className="card p-5 text-center"><p className="text-sm text-ink/45">Aucun accès actif.</p></div>
            ) : active.map((a) => (
              <div key={a.userId} className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-green-50">
                    <UserCheck size={18} className="text-green-600" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{a.email}</p>
                    <p className="mt-0.5 text-xs text-ink/45">Accès depuis le {formatDateTime(a.since)}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-ink/45">
                      <Clock size={11} /> {a.lastSignInAt ? `Dernière connexion le ${formatDateTime(a.lastSignInAt)}` : 'Jamais connectée'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setConfirm({ kind: 'revoke', access: a })}
                  className="rounded-full border border-red-200 px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50"
                >
                  Retirer l’accès
                </button>
              </div>
            ))}
          </section>
        </>
      )}

      {confirm?.kind === 'cancel' && (
        <ConfirmDialog
          title="Annuler l’invitation"
          message={`L’invitation envoyée à ${confirm.invitation.email} ne permettra plus d’obtenir l’accès.`}
          confirmLabel="Annuler l’invitation"
          cancelLabel="Retour"
          danger
          busy={busy}
          onConfirm={() => void handleConfirm()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'revoke' && (
        <ConfirmDialog
          title="Retirer l’accès"
          message={`${confirm.access.email} : l’accès est coupé immédiatement, même si une session est ouverte.`}
          confirmLabel="Retirer l’accès"
          cancelLabel="Retour"
          danger
          busy={busy}
          onConfirm={() => void handleConfirm()}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

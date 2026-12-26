import { useCallback, useEffect, useState } from 'react';
import { fetchTeam, inviteTeamMember, removeTeamMember, updateTeamMember, type TeamData, type TeamMember } from '@/lib/supabaseShopTeam';
import { TEAM_SECTIONS, teamChoiceError, teamChoiceSummary, type TeamChoice, type TeamSection } from '@/lib/shopTeamCore';
import { isValidEmail } from '@/lib/authErrors';
import ConfirmDialog from '../../components/blog/ConfirmDialog';
import { AlertCircle, Check, Loader2, Plus } from 'lucide-react';

// « Équipe » : propriétaire d'Ezial Boutique seulement (la base refuse tout autre compte). Elle ajoute une personne, choisit ses
// pages et, pour les commandes, ses fournisseurs. Un changement ou un retrait agit tout de suite.
const EMPTY: TeamChoice = { sections: ['commandes'], allSuppliers: false, supplierIds: [], noSupplierItems: false };
const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function CheckRow({ checked, onChange, label, hint }: { checked: boolean; onChange: () => void; label: string; hint?: string }) {
  return (
    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 py-1.5">
      <input type="checkbox" className="h-5 w-5 flex-shrink-0 accent-burgundy" checked={checked} onChange={onChange} />
      <span className="text-sm text-ink">{label}{hint && <span className="block text-xs text-ink/55">{hint}</span>}</span>
    </label>
  );
}

function ChoiceFields({ choice, set, team }: { choice: TeamChoice; set: (c: TeamChoice) => void; team: TeamData }) {
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="text-sm font-semibold text-ink">Ce que cette personne voit</legend>
        {TEAM_SECTIONS.map((s) => (
          <CheckRow key={s.key} label={s.label} hint={s.hint} checked={choice.sections.includes(s.key)} onChange={() => set({ ...choice, sections: toggle<TeamSection>(choice.sections, s.key) })} />
        ))}
      </fieldset>
      {choice.sections.includes('commandes') && (
        <fieldset className="rounded-xl bg-cream/60 p-3">
          <legend className="float-left w-full text-sm font-semibold text-ink">Commandes de quels fournisseurs ?</legend>
          <div className="clear-both">
            <CheckRow label="Tous les fournisseurs" checked={choice.allSuppliers} onChange={() => set({ ...choice, allSuppliers: !choice.allSuppliers })} />
            {!choice.allSuppliers && (
              <div className="grid border-t border-line sm:grid-cols-2 sm:gap-x-4">
                {team.suppliers.map((s) => (
                  <CheckRow key={s.id} label={s.name} checked={choice.supplierIds.includes(s.id)} onChange={() => set({ ...choice, supplierIds: toggle(choice.supplierIds, s.id) })} />
                ))}
                <CheckRow label="Articles sans fournisseur" hint={`${team.withoutSupplier} produit${team.withoutSupplier > 1 ? 's' : ''} en vente`} checked={choice.noSupplierItems} onChange={() => set({ ...choice, noSupplierItems: !choice.noSupplierItems })} />
              </div>
            )}
          </div>
        </fieldset>
      )}
    </div>
  );
}

export default function SellerTeam() {
  const [team, setTeam] = useState<TeamData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<'new' | string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [choice, setChoice] = useState<TeamChoice>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [removing, setRemoving] = useState<TeamMember | null>(null);

  const load = useCallback(async () => {
    const r = await fetchTeam();
    if ('error' in r) setLoadError(r.error); else { setLoadError(''); setTeam(r); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const open = (m: TeamMember | null) => {
    setError(''); setNotice(''); setName(''); setEmail('');
    setChoice(m ? { sections: m.sections, allSuppliers: m.allSuppliers, supplierIds: m.supplierIds, noSupplierItems: m.noSupplierItems } : EMPTY);
    setEditing(m ? m.id : 'new');
  };

  const save = async () => {
    const problem = editing === 'new' && !name.trim() ? 'Indiquez le nom de la personne.' : editing === 'new' && !isValidEmail(email) ? 'Adresse e-mail invalide.' : teamChoiceError(choice);
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    if (editing === 'new') {
      const r = await inviteTeamMember(email.trim().toLowerCase(), name.trim(), choice);
      if (r.error) { setBusy(false); setError(r.error); return; }
      setNotice(r.mode === 'invite' ? `Invitation envoyée à ${email.trim()}. La personne ouvre le lien et choisit son mot de passe.`
        : r.mode === 'login_link' ? `${email.trim()} a déjà un compte Ezial : lien de connexion envoyé.`
          : `Accès enregistré, mais l’e-mail n’est pas parti. ${email.trim()} peut se connecter à Ezial Pro avec son compte.`);
    } else if (editing) {
      const r = await updateTeamMember(editing, choice);
      if (r.error) { setBusy(false); setError(r.error); return; }
      setNotice('Accès modifié.');
    }
    await load();
    setBusy(false); setEditing(null);
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    const r = await removeTeamMember(removing.id);
    setBusy(false); setRemoving(null);
    if (r.error) { setLoadError(r.error); return; }
    setNotice('Accès retiré.'); setEditing(null);
    void load();
  };

  if (!team) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-semibold text-ink">Équipe</h1>
        <div className="card p-10 text-center">{loadError ? <><p className="text-sm text-burgundy">{loadError}</p><button onClick={() => void load()} className="btn-outline mt-3">Réessayer</button></> : <Loader2 size={20} className="mx-auto animate-spin text-ink/30" />}</div>
      </div>
    );
  }

  const names = new Map(team.suppliers.map((s) => [s.id, s.name]));
  const formActions = (
    <>
      {error && <p role="alert" className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={14} className="mt-0.5 flex-shrink-0" /> {error}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void save()} disabled={busy} className="btn-primary min-h-[44px]">{busy && <Loader2 size={15} className="animate-spin" />} {editing === 'new' ? 'Envoyer l’invitation' : 'Enregistrer'}</button>
        <button onClick={() => setEditing(null)} disabled={busy} className="btn-outline min-h-[44px]">Fermer</button>
      </div>
    </>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold text-ink">Équipe</h1>
        {editing !== 'new' && <button onClick={() => open(null)} className="btn-primary min-h-[44px]"><Plus size={16} /> Ajouter une personne</button>}
      </div>
      {notice && <p role="status" className="flex items-start gap-1.5 rounded-lg bg-green-50 p-3 text-sm text-green-700"><Check size={15} className="mt-0.5 flex-shrink-0" /> {notice}</p>}
      {loadError && <p className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{loadError}</p>}

      {editing === 'new' && (
        <section className="card space-y-4 p-4">
          <h2 className="font-display text-lg font-semibold text-ink">Nouvelle personne</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-ink/60">Nom<input className="input-field mt-1.5" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block text-xs font-medium text-ink/60">E-mail<input type="email" autoCapitalize="none" autoComplete="off" className="input-field mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          </div>
          <ChoiceFields choice={choice} set={(c) => { setChoice(c); setError(''); }} team={team} />
          {formActions}
        </section>
      )}

      {team.members.length === 0 && editing !== 'new' && <div className="card p-10 text-center"><p className="text-sm text-ink/45">Personne pour le moment</p></div>}
      {team.members.map((m) => (
        <section key={m.id} className="card space-y-4 p-4">
          <div>
            <h2 className="break-words text-base font-semibold text-ink">{m.name}</h2>
            <p className="break-all text-xs text-ink/55">{m.email} · {m.joined ? 'Accès actif' : 'Invitation en attente'}</p>
            {editing !== m.id && <p className="mt-2 text-sm text-ink/75">{teamChoiceSummary(m, names)}</p>}
          </div>
          {editing === m.id ? <><ChoiceFields choice={choice} set={(c) => { setChoice(c); setError(''); }} team={team} />{formActions}</> : (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => open(m)} className="btn-outline min-h-[44px]">Modifier</button>
              <button onClick={() => setRemoving(m)} className="btn-outline min-h-[44px] text-red-700">Retirer l’accès</button>
            </div>
          )}
        </section>
      ))}
      {removing && (
        <ConfirmDialog title="Retirer l’accès" message={`${removing.name} ne verra plus rien, tout de suite.`} confirmLabel="Retirer l’accès" cancelLabel="Retour" danger busy={busy} onConfirm={() => void remove()} onCancel={() => setRemoving(null)} />
      )}
    </div>
  );
}

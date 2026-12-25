import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { staffSpaceOrigin } from '@/lib/staffSpace';
import { fetchMyShopAccess } from '@/lib/supabaseShopTeam';
import PasswordField from '@/components/PasswordField';
import { Check, Loader2, AlertCircle } from 'lucide-react';

const EXPIRED_OR_USED_ERROR = "Ce lien a déjà été utilisé ou n'est plus valide. Demandez un nouveau lien pour choisir un nouveau mot de passe.";
const INVITE_EXPIRED_OR_USED_ERROR = "Ce lien d'invitation a déjà été utilisé ou n'est plus valide. Si vous avez déjà choisi votre mot de passe, connectez-vous à Ezial Pro ; sinon, demandez une nouvelle invitation au compte principal Ezial.";

// Écran de connexion d'Ezial Pro pour une personne invitée : l'espace administrateur
// (admin.ezial.net), seul endroit où sa connexion par courriel et mot de passe est proposée.
// Hors ezial.net (aperçu, local), l'hôte courant.
function invitedLoginUrl(): string {
  return `${staffSpaceOrigin('admin')}/pro`;
}

// Standalone — rendered by App.tsx OUTSIDE AppProvider/ProProvider the
// moment a Supabase password-recovery link is detected, since the same
// recovery link can belong to a customer, a seller or an admin account and
// none of those contexts need to be mounted just to set a new password.
// By the time the form is submitted, supabase-js has already turned the
// recovery link's URL into a real (recovery-scoped) session automatically
// (detectSessionInUrl, on by default) — updateUser() below just needs that
// session to already exist, which it does.
//
// `invite` : lien d'invitation (type=invite, personne « opérations » invitée par le
// compte principal) — même formulaire, textes d'accueil, puis écran de connexion
// d'Ezial Pro. La réinitialisation ordinaire est inchangée.
export default function ResetPasswordPage({ invite = false }: { invite?: boolean }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [teamShop, setTeamShop] = useState('');
  const [linkValid, setLinkValid] = useState<'checking' | 'valid' | 'invalid'>('checking');

  useEffect(() => {
    // detectSessionInUrl runs on client creation, so by the time this effect
    // runs a valid recovery link has already become a real session — no
    // session at all means the link was already used, or is malformed/expired.
    supabase.auth.getSession().then(({ data }) => setLinkValid(data.session ? 'valid' : 'invalid'));
  }, []);

  const handleSubmit = async () => {
    setError('');
    if (password.length < 8) { setError('Le mot de passe doit contenir au moins 8 caractères.'); return; }
    if (password !== confirm) { setError('Les mots de passe ne correspondent pas.'); return; }
    setSubmitting(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSubmitting(false);
    if (updateError) { setLinkValid('invalid'); return; }
    if (invite) {
      // Équipe d'Ezial Boutique : la session est gardée, l'espace boutique s'ouvre directement.
      const access = await fetchMyShopAccess();
      if (access && 'shopId' in access) { setTeamShop(access.shopName); setDone(true); window.setTimeout(() => goTo('/pro/seller'), 1500); return; }
    }
    setDone(true);
    if (invite) {
      // La personne se connecte ensuite elle-même (courriel + mot de passe) dans Ezial Pro, où son
      // accès est vérifié par le serveur ; la session du lien n'est pas conservée sur cet appareil.
      await supabase.auth.signOut({ scope: 'local' });
      window.setTimeout(() => { window.location.href = invitedLoginUrl(); }, 1500);
    }
  };

  // A real app route ('/profil', '/pro') — a different pathname is a
  // genuine cross-document navigation, so the browser reloads on its own.
  const goTo = (route: string) => {
    // Toujours une page du site : un chemin interne, jamais « //hôte » ni « /\\hôte ».
    const safe = /^\/(?![/\\])/.test(route) ? route : '/';
    window.location.href = `${window.location.origin}${safe}`;
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-cream/40 px-4">
      <div className="card w-full max-w-sm p-6">
        <h1 className="font-display text-xl font-semibold text-ink">{invite ? 'Bienvenue sur Ezial Pro' : 'Nouveau mot de passe'}</h1>
        {linkValid === 'checking' ? (
          <div className="mt-6 flex justify-center"><Loader2 size={20} className="animate-spin text-ink/30" /></div>
        ) : done && teamShop ? (
          <div className="mt-5 space-y-4">
            <p className="flex items-center gap-2 text-sm font-medium text-green-700"><Check size={16} /> Mot de passe enregistré.</p>
            <button onClick={() => goTo('/pro/seller')} className="btn-primary w-full">Ouvrir {teamShop}</button>
          </div>
        ) : done && invite ? (
          <div className="mt-5 space-y-4">
            <p className="flex items-center gap-2 text-sm font-medium text-green-700"><Check size={16} /> Mot de passe enregistré.</p>
            <p className="text-sm text-ink/55">Connectez-vous à Ezial Pro avec votre courriel et ce mot de passe.</p>
            <button onClick={() => { window.location.href = invitedLoginUrl(); }} className="btn-primary w-full">Se connecter à Ezial Pro</button>
          </div>
        ) : done ? (
          <div className="mt-5 space-y-4">
            <p className="flex items-center gap-2 text-sm font-medium text-green-700"><Check size={16} /> Mot de passe mis à jour.</p>
            <div className="flex flex-col gap-2">
              <button onClick={() => goTo('/profil')} className="btn-primary w-full">Aller à Mon compte</button>
              <button onClick={() => goTo('/pro')} className="btn-outline w-full">Aller à Ezial Pro</button>
            </div>
          </div>
        ) : linkValid === 'invalid' && invite ? (
          <div className="mt-5 space-y-4">
            <p className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {INVITE_EXPIRED_OR_USED_ERROR}</p>
            <button onClick={() => { window.location.href = invitedLoginUrl(); }} className="btn-primary w-full">Aller à Ezial Pro</button>
          </div>
        ) : linkValid === 'invalid' ? (
          <div className="mt-5 space-y-4">
            <p className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {EXPIRED_OR_USED_ERROR}</p>
            <div className="flex flex-col gap-2">
              <button onClick={() => goTo('/profil')} className="btn-primary w-full">Demander un nouveau lien (client)</button>
              <button onClick={() => goTo('/pro')} className="btn-outline w-full">Demander un nouveau lien (vendeur)</button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="text-sm text-ink/55">{invite ? 'Choisissez votre mot de passe pour activer votre accès.' : 'Choisissez un nouveau mot de passe pour votre compte.'}</p>
            <div>
              <label className="block text-xs font-medium text-ink/60 mb-1.5">Nouveau mot de passe</label>
              <PasswordField value={password} onChange={setPassword} placeholder="8 caractères minimum" />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink/60 mb-1.5">Confirmer le mot de passe</label>
              <PasswordField value={confirm} onChange={setConfirm} />
            </div>
            {error && <p className="flex items-start gap-1.5 text-xs text-burgundy"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> {error}</p>}
            <button onClick={() => void handleSubmit()} disabled={submitting} className="btn-primary w-full">
              {submitting ? <><Loader2 size={16} className="animate-spin" /> Mise à jour...</> : invite ? 'Enregistrer mon mot de passe' : 'Mettre à jour le mot de passe'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

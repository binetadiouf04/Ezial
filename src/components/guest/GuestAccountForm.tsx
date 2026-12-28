import { useState } from 'react';
import { AlertCircle, Loader2, MailCheck } from 'lucide-react';
import { useApp, rememberResumeRoute } from '@/store/AppContext';
import { isValidEmail } from '@/lib/authErrors';
import PasswordField from '@/components/PasswordField';

/**
 * Création de compte après une commande sans compte : seulement un e-mail et un mot de passe (nom et téléphone déjà connus).
 * Les commandes, le panier et les favoris suivent le compte (guest_state + claim_guest_orders).
 */
export default function GuestAccountForm({ email: initialEmail = '', onLogin }: { email?: string; onLogin?: () => void }) {
  const { customerUser, signUpCustomerAccount } = useApp();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [taken, setTaken] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    setError(''); setTaken(false);
    if (!isValidEmail(email)) { setError('Adresse email invalide.'); return; }
    if (password.length < 8) { setError('Le mot de passe doit contenir au moins 8 caractères.'); return; }
    setSubmitting(true);
    const result = await signUpCustomerAccount({
      firstName: customerUser?.firstName ?? '', lastName: customerUser?.lastName ?? '', phone: customerUser?.phone ?? undefined, email: email.trim(), password,
    });
    setSubmitting(false);
    if ('error' in result) { setError(result.error); setTaken(result.code === 'email_taken'); return; }
    if (result.status === 'pending_confirmation') { rememberResumeRoute('/profil'); setSent(true); }
  };

  if (sent) {
    return (
      <div className="flex items-start gap-3" role="status">
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700"><MailCheck size={20} aria-hidden="true" /></span>
        <p className="text-sm text-ink/75"><span className="font-semibold text-ink">Dernière étape : ouvrez le lien envoyé à {email.trim()}.</span> Vos commandes, votre panier et vos favoris seront dans votre compte. Pensez à vérifier vos spams.</p>
      </div>
    );
  }

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div>
        <label htmlFor="invitee-email" className="mb-1.5 block text-xs font-medium text-ink/60">Email</label>
        <input id="invitee-email" type="email" autoComplete="email" className="input-field" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <span className="mb-1.5 block text-xs font-medium text-ink/60">Mot de passe</span>
        <PasswordField value={password} onChange={setPassword} placeholder="8 caractères minimum" />
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
          <span>{error}{taken && onLogin && <> <button type="button" onClick={onLogin} className="font-medium underline">Se connecter</button></>}</span>
        </p>
      )}
      <button type="submit" disabled={submitting} className="btn-primary w-full">{submitting ? <><Loader2 size={16} className="animate-spin" /> Création…</> : 'Créer mon compte gratuit'}</button>
      {onLogin && !taken && <button type="button" onClick={onLogin} className="w-full text-center text-xs font-medium text-burgundy hover:underline">J’ai déjà un compte</button>}
    </form>
  );
}

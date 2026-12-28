import { lazy, Suspense, useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { shopForCurrentUser } from '@/lib/supabaseSellerAuth';
import type { EmailLink } from '@/lib/emailLink';

const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'));
const AuthConfirmPage = lazy(() => import('@/pages/AuthConfirmPage'));

function Waiting() {
  return <div className="flex min-h-screen items-center justify-center bg-cream/40" role="status" aria-label="Ouverture de votre espace"><Loader2 size={24} className="animate-spin text-burgundy" /></div>;
}

/**
 * Lien d'e-mail ouvert directement sur ezial.net : échange le jeton (une seule fois) contre une session, puis affiche
 * l'écran habituel. link = null : ancien lien de connexion, déjà échangé par supabase-js.
 * Connexion (équipe) : la personne arrive dans sa boutique, plus sur l'accueil.
 */
export default function EmailLinkPage({ link }: { link: EmailLink | null }) {
  const [state, setState] = useState<'checking' | 'ready' | 'invalid' | 'offline'>('checking');
  const [attempt, setAttempt] = useState(0);
  const type = link?.type ?? 'magiclink';

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (link) {
        const { data, error } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.type });
        if (cancelled) return;
        // Réseau coupé : le lien n'a pas servi, on peut réessayer.
        if (error?.name === 'AuthRetryableFetchError') { setState('offline'); return; }
        if (error || !data.session) { setState('invalid'); return; }
      }
      if (type !== 'magiclink') { setState('ready'); return; }
      const shop = await shopForCurrentUser().catch(() => null);
      if (!cancelled) window.location.replace(shop ? '/pro/seller' : '/');
    })();
    return () => { cancelled = true; };
  }, [link, type, attempt]);

  if (state === 'ready') {
    return <Suspense fallback={<Waiting />}>{type === 'signup' ? <AuthConfirmPage /> : <ResetPasswordPage invite={type === 'invite'} />}</Suspense>;
  }
  if (state === 'checking') return <Waiting />;

  const forTeam = type === 'invite' || type === 'magiclink';
  return (
    <div className="flex min-h-screen items-center justify-center bg-cream/40 px-4">
      <div className="card w-full max-w-sm p-6">
        <h1 className="font-display text-xl font-semibold text-ink">{state === 'offline' ? 'Connexion impossible' : 'Ce lien n’est plus valable'}</h1>
        <p className="mt-3 flex items-start gap-1.5 text-sm text-ink/70">
          <AlertCircle size={15} className="mt-0.5 flex-shrink-0 text-burgundy" />
          {state === 'offline'
            ? 'Vérifiez votre connexion internet, puis réessayez.'
            : forTeam
              ? 'Il a déjà servi ou a expiré. Connectez-vous avec votre e-mail et votre mot de passe, ou demandez une nouvelle invitation.'
              : 'Il a déjà servi ou a expiré. Connectez-vous, ou demandez un nouveau lien depuis l’écran de connexion.'}
        </p>
        <div className="mt-5 flex flex-col gap-2">
          {state === 'offline'
            ? <button type="button" onClick={() => { setState('checking'); setAttempt((n) => n + 1); }} className="btn-primary w-full">Réessayer</button>
            : <>
                {!forTeam && <a href="/profil" className="btn-primary w-full text-center">Mon compte</a>}
                <a href="/pro?vue=connexion" className={`${forTeam ? 'btn-primary' : 'btn-outline'} w-full text-center`}>Espace boutique</a>
              </>}
        </div>
      </div>
    </div>
  );
}

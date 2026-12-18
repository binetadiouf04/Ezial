import { useState, useEffect, Suspense, lazy } from 'react';
import { usePro } from '../ProContext';
import { useApp } from '@/store/AppContext';
import type { Role } from '../data';
import LoginForm from '../components/LoginForm';
import AdminMfaChallenge from '../components/AdminMfaChallenge';
import SellerAuthPanel from '../components/SellerAuthPanel';
import DriverLoginPanel from '../components/DriverLoginPanel';
import { getStaffSpace } from '@/lib/staffSpace';
import { useNoIndex } from '@/lib/seoHead';
import { BECOME_SELLER_ROUTE } from '@/lib/sellerIntent';
import { Loader2, WifiOff } from 'lucide-react';

// Each role's layout (and every page it pulls in) is its own chunk — a
// seller logging in never has to download the admin dashboard's code, or
// the driver app's, and vice versa.
const SellerLayout = lazy(() => import('../layouts/SellerLayout'));
const DriverLayout = lazy(() => import('../layouts/DriverLayout'));
const AdminLayout = lazy(() => import('../layouts/AdminLayout'));

function ProRouteFallback({ label }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-cream" role="status" aria-live="polite">
      <Loader2 size={24} className="animate-spin text-burgundy/60" />
      {label && <p className="text-sm text-ink/60">{label}</p>}
    </div>
  );
}

// Ouverture de la boutique en cours : le chargement ne bloque jamais la personne.
// Après 2 s, un bouton « Me connecter » ouvre directement le formulaire de connexion.
function RestoringScreen({ label, onLogin }: { label: string; onLogin: () => void }) {
  const [showLogin, setShowLogin] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setShowLogin(true), 2000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-cream p-4" role="status" aria-live="polite">
      <Loader2 size={24} className="animate-spin text-burgundy/60" />
      <p className="text-sm text-ink/60">{label}</p>
      {showLogin && (
        <button type="button" onClick={onLogin} className="btn-primary mt-3 w-full max-w-xs">Me connecter</button>
      )}
    </div>
  );
}

export default function ProEntryPage() {
  const { role, authRestoring, authRestoreFailed, retryAuthRestore, abandonAuthRestore, adminMfaChallenge, login, verifySellerLogin, signUpSellerAccount, requestSellerPasswordReset, resendSellerConfirmationEmail, resendSellerConfirmationForLogin, verifyAdminLogin, checkDriverUsername, createDriverPin, signInDriverWithPin } = usePro();
  const { navigate: navigateApp } = useApp();
  // admin.ezial.net → administrateur, livreur.ezial.net → livreur. Ces deux
  // espaces n'existent plus sur le site public : ni lien, ni écran, et une
  // session de ce type n'y ouvre rien. Le site public n'ouvre que l'espace
  // vendeur. Les droits restent contrôlés côté serveur dans tous les cas.
  const staffSpace = getStaffSpace();
  useNoIndex(staffSpace !== null);
  // On the public site, /pro is the seller sign-in itself: « Ma boutique »
  // opens it on login (?vue=connexion), « Devenir vendeur » on shop creation
  // (?vue=inscription). The commercial presentation (plans, steps) lives on
  // /devenir-vendeur, not here.
  const [selectedRole, setSelectedRole] = useState<Role | null>(staffSpace ?? 'seller');
  const [sellerInitialView] = useState<'login' | 'signup'>(() =>
    new URLSearchParams(window.location.search).get('vue') === 'inscription' ? 'signup' : 'login');

  const roleAllowedHere = role === 'seller' ? staffSpace === null : role === staffSpace;

  // Connexion administrateur en attente du code à 6 chiffres : rien d'autre
  // ne s'affiche dans l'espace administrateur tant qu'il n'est pas validé.
  if (adminMfaChallenge && staffSpace === 'admin') {
    return <AdminMfaChallenge />;
  }

  // Session existante en cours de vérification : jamais l'écran de connexion entre-temps.
  if (authRestoring && !role) {
    return <RestoringScreen label={staffSpace === 'driver' ? 'Ouverture de votre espace…' : staffSpace === 'admin' ? 'Ouverture de l’administration…' : 'Ouverture de votre boutique…'} onLogin={abandonAuthRestore} />;
  }

  // Session enregistrée mais vérification impossible (réseau coupé ou lent, serveur
  // indisponible) : jamais l'écran de connexion — le vendeur n'est pas déconnecté.
  if (authRestoreFailed && !role && staffSpace === null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream p-4">
        <div className="card w-full max-w-sm p-6 text-center" role="alert" aria-live="polite">
          <WifiOff size={28} strokeWidth={1.5} className="mx-auto text-burgundy/70" aria-hidden="true" />
          <h1 className="mt-3 font-display text-2xl text-ink">Connexion impossible</h1>
          <p className="mt-2 text-sm text-ink/70">
            Session conservée : votre boutique s’ouvrira au retour du réseau.
          </p>
          <button type="button" onClick={retryAuthRestore} className="btn-primary mt-5 w-full">Réessayer</button>
          <button type="button" onClick={abandonAuthRestore} className="mt-3 text-xs text-ink/60 underline underline-offset-2">
            Autre compte
          </button>
        </div>
      </div>
    );
  }

  // If seller is logged in, render the seller layout
  if (role === 'seller' && roleAllowedHere) {
    return <Suspense fallback={<ProRouteFallback />}><SellerLayout /></Suspense>;
  }

  // If driver is logged in, render the driver layout
  if (role === 'driver' && roleAllowedHere) {
    return <Suspense fallback={<ProRouteFallback />}><DriverLayout /></Suspense>;
  }

  // If admin is logged in, render the admin layout
  if (role === 'admin' && roleAllowedHere) {
    return <Suspense fallback={<ProRouteFallback />}><AdminLayout /></Suspense>;
  }

  // Login form for selected role — seller gets its own richer panel
  // (login/signup/forgot password); admin/driver keep the simple form.
  if (selectedRole === 'seller') {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-4">
        <SellerAuthPanel
          onBack={() => navigateApp(sellerInitialView === 'signup' ? BECOME_SELLER_ROUTE : '/')}
          onLogin={(id, name, shopInfo) => login('seller', id, name, shopInfo)}
          verifySeller={verifySellerLogin}
          signUpSeller={signUpSellerAccount}
          // Le compte client connecté n'est PAS proposé pour la boutique : rien ne dit
          // que la personne veut utiliser la même adresse e-mail. L'espace vendeur
          // a toujours son propre compte (connexion ou création avec son e-mail).
          requestPasswordReset={requestSellerPasswordReset}
          resendConfirmationEmail={resendSellerConfirmationEmail}
          resendConfirmationForLogin={resendSellerConfirmationForLogin}
          initialView={sellerInitialView}
        />
      </div>
    );
  }

  if (selectedRole === 'driver') {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-4">
        <DriverLoginPanel
          onBack={staffSpace ? undefined : () => setSelectedRole(null)}
          onLogin={(id, name) => login('driver', id, name)}
          checkUsername={checkDriverUsername}
          createPin={createDriverPin}
          signIn={signInDriverWithPin}
        />
      </div>
    );
  }

  if (selectedRole) {
    return (
      <div className="min-h-screen bg-cream flex items-center justify-center p-4">
        <LoginForm role={selectedRole} onBack={staffSpace ? undefined : () => setSelectedRole(null)} onLogin={(id, name, shopInfo) => login(selectedRole, id, name, shopInfo)} verifySeller={verifySellerLogin} verifyAdmin={verifyAdminLogin} />
      </div>
    );
  }

  // Only reachable on a staff host with no role picked (never: staffSpace
  // always preselects it) — kept as a safe fallback.
  return <ProRouteFallback />;
}

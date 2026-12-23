import { Component, type ErrorInfo, type ReactNode } from 'react';

// Filet de sécurité : si une page ne peut pas s'afficher (le plus souvent un fichier d'une ancienne version supprimé par un
// nouveau déploiement, pour quelqu'un qui avait gardé le site ouvert), on recharge la page UNE fois automatiquement pour obtenir
// la nouvelle version, au plus une fois par minute (jamais de boucle, même sans stockage). Si le problème persiste, on évite
// l'écran blanc, on propose de recharger et on affiche un court détail technique que la personne peut transmettre.
const RELOAD_KEY = 'ezial-boundary-reload-at';
const RELOAD_GAP_MS = 60_000;

/** Autorise un rechargement automatique : seulement si le garde-fou a pu être enregistré (sinon, risque de boucle). */
function claimAutoReload(): boolean {
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (now - last < RELOAD_GAP_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
    return window.sessionStorage.getItem(RELOAD_KEY) === String(now);
  } catch {
    return false;
  }
}

interface State { failed: boolean; detail: string }

export default class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false, detail: '' };

  static getDerivedStateFromError(error: unknown): State {
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return { failed: true, detail: text.slice(0, 140) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Ezial — erreur d’affichage', error, info.componentStack);
    if (claimAutoReload()) window.location.reload();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-cream px-4">
        <div className="w-full max-w-sm text-center">
          <p className="font-logo text-2xl tracking-[0.12em] text-burgundy">EZIAL</p>
          <h1 className="mt-4 font-display text-xl font-semibold text-ink">Cette page n’a pas pu s’afficher</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink/60">Une nouvelle version d’Ezial est peut-être disponible. Rechargez pour continuer.</p>
          <button type="button" onClick={() => window.location.reload()} className="btn-primary mt-6">Recharger</button>
          {this.state.detail && <p className="mt-6 break-words text-[11px] leading-snug text-ink/35">Détail : {this.state.detail}</p>}
        </div>
      </div>
    );
  }
}

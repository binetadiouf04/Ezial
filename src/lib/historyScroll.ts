import { entryKey, isRestorablePath, loadEntryPosition, restoreStep, saveEntryPosition, type ScrollStore } from './historyScrollCore';

// Restauration générique du défilement au retour (bouton de l'application, du navigateur, geste iPhone).
// Les nouvelles navigations (liens, menus) passent toujours par scrollToTopNow : seul un VRAI retour (popstate natif)
// restaure. La page peut encore charger (chargement à la demande, produits) : on réessaie jusqu'à ce que la place existe.
let started = false;
let currentKey = '';
let restoring = false;
let cancelRestore: (() => void) | null = null;

function store(): ScrollStore | null {
  try { return window.sessionStorage; } catch { return null; }
}
function here(): string { return (window.location.pathname.replace(/\/+$/, '') || '/') + window.location.search; }
function histIdx(): number {
  const st = window.history.state as { ezialIdx?: number } | null;
  return typeof st?.ezialIdx === 'number' ? st.ezialIdx : 0;
}
function jump(y: number): void {
  try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); return; } catch { /* ancien navigateur */ }
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  window.scrollTo(0, y);
  root.style.scrollBehavior = previous;
}

/** À appeler JUSTE AVANT un pushState : mémorise la place de la page quittée et abandonne toute restauration en cours. */
export function rememberBeforePush(): void {
  if (typeof window === 'undefined') return;
  const wasRestoring = restoring;
  cancelRestore?.();
  const s = store();
  // Si une restauration était en cours, la place mémorisée est la bonne : window.scrollY peut être provisoire.
  if (s && !wasRestoring && isRestorablePath(here())) saveEntryPosition(s, currentKey || entryKey(histIdx(), here()), window.scrollY);
}

/** À appeler APRÈS un pushState : la nouvelle entrée devient l'entrée courante. */
export function syncAfterPush(): void {
  if (typeof window === 'undefined') return;
  currentKey = entryKey(histIdx(), here());
}

function restoreTo(target: number): void {
  cancelRestore?.();
  restoring = true;
  const start = Date.now();
  let stable = 0;
  let raf = 0;
  const events = ['wheel', 'touchstart', 'keydown', 'mousedown'];
  const stop = () => {
    restoring = false; cancelRestore = null;
    window.cancelAnimationFrame(raf);
    for (const ev of events) window.removeEventListener(ev, stop);
  };
  cancelRestore = stop;
  for (const ev of events) window.addEventListener(ev, stop, { passive: true });
  const tick = () => {
    const step = restoreStep({
      target, docHeight: document.documentElement.scrollHeight, viewport: window.innerHeight, current: window.scrollY,
    });
    if (step.scrollTo !== null) { jump(step.scrollTo); stable = 0; } else if (step.reached) stable += 1;
    // On tient la place ~0,5 s une fois atteinte (images et cartes finissent de s'afficher), 5 s au plus.
    if (stable >= 30 || Date.now() - start > 5000) { stop(); return; }
    raf = window.requestAnimationFrame(tick);
  };
  raf = window.requestAnimationFrame(tick);
}

/** Installe le suivi du défilement et la restauration au retour (une seule fois). */
export function startHistoryScroll(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  try { window.history.scrollRestoration = 'manual'; } catch { /* sans effet */ }
  currentKey = entryKey(histIdx(), here());

  let raf = 0;
  window.addEventListener('scroll', () => {
    if (restoring || raf) return; // pendant la restauration, la page courte ne doit pas écraser la place mémorisée
    raf = window.requestAnimationFrame(() => {
      raf = 0;
      const s = store();
      if (s && isRestorablePath(here())) saveEntryPosition(s, currentKey, window.scrollY);
    });
  }, { passive: true });

  window.addEventListener('popstate', (e) => {
    cancelRestore?.();
    currentKey = entryKey(histIdx(), here());
    if (!e.isTrusted) return; // popstate synthétique de navigateTo : nouvelle page, pas un retour
    const s = store();
    if (!s || !isRestorablePath(here())) return;
    const y = loadEntryPosition(s, currentKey);
    if (y !== null) restoreTo(y);
  });

  // Rechargement de la page : on retrouve aussi sa place.
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const s = store();
    if (s && nav && (nav.type === 'reload' || nav.type === 'back_forward') && isRestorablePath(here())) {
      const y = loadEntryPosition(s, currentKey);
      if (y !== null) restoreTo(y);
    }
  } catch { /* sans effet */ }
}

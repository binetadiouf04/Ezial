// Mémoire du défilement par entrée d'historique du site public : au bouton « Retour » (application, navigateur,
// geste iPhone), la page précédente se rouvre exactement à la même place. Logique pure, testée par
// historyScrollCore.test.mjs ; le branchement navigateur est dans historyScroll.ts.
export interface ScrollStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const PREFIX = 'ezial:hscroll:';
const MAX_ENTRIES = 60;
const INDEX_KEY = PREFIX + 'index';

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

/** Pages jamais restaurées : paiement et espace pro (qui a sa propre mémoire). */
export function isRestorablePath(pathAndSearch: string): boolean {
  const path = pathAndSearch.split('?')[0].split('#')[0];
  return !(
    path === '/checkout' || path.startsWith('/checkout/') ||
    path === '/pro' || path.startsWith('/pro/') ||
    path.startsWith('/commande/')
  );
}

/** Clé d'une entrée d'historique : rang dans l'historique + adresse (le rang seul est réutilisé après un retour puis une nouvelle page). */
export function entryKey(idx: number, pathAndSearch: string): string {
  return `${idx}|${pathAndSearch}`;
}

export function saveEntryPosition(store: ScrollStore, key: string, y: number): void {
  if (!Number.isFinite(y) || y < 0) return;
  safe(() => {
    const raw = store.getItem(INDEX_KEY);
    const order: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    const next = order.filter((k) => k !== key);
    next.push(key);
    while (next.length > MAX_ENTRIES) { const old = next.shift(); if (old) store.removeItem(PREFIX + old); }
    store.setItem(INDEX_KEY, JSON.stringify(next));
    store.setItem(PREFIX + key, String(Math.round(y)));
  }, undefined);
}

export function loadEntryPosition(store: ScrollStore, key: string): number | null {
  const raw = safe(() => store.getItem(PREFIX + key), null);
  const y = raw === null ? NaN : Number(raw);
  return Number.isFinite(y) && y > 0 ? y : null;
}

export interface RestoreState { target: number; docHeight: number; viewport: number; current: number; }

/**
 * Un pas de la restauration : la page se (re)charge, on réessaie tant que le document est trop court.
 * `scrollTo` : position à appliquer maintenant, ou null si l'on y est déjà ; `reached` : la cible est atteignable et atteinte.
 */
export function restoreStep(s: RestoreState): { scrollTo: number | null; reached: boolean } {
  const maxY = Math.max(0, s.docHeight - s.viewport);
  const reachable = maxY >= s.target - 1;
  const goal = reachable ? s.target : maxY;
  const scrollTo = Math.abs(s.current - goal) > 1 ? goal : null;
  return { scrollTo, reached: reachable && scrollTo === null };
}

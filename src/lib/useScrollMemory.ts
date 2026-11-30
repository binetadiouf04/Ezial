import { useCallback, useEffect } from 'react';
import { markReturning, savePosition, takeReturnPosition, type ScrollStore } from './scrollMemoryCore';

function store(): ScrollStore | null {
  try { return typeof window !== 'undefined' ? window.sessionStorage : null; } catch { return null; }
}

/**
 * Mémorise le défilement d'une liste et le restaure au retour d'une fiche.
 * `ready` : la liste est affichée (données chargées). Renvoie `rememberBeforeLeaving()` à appeler quand on ouvre une fiche.
 */
export function useScrollMemory(key: string, ready: boolean): () => void {
  // Suivi du défilement tant que la liste est affichée.
  useEffect(() => {
    const s = store();
    if (!s || !ready) return;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => { raf = 0; savePosition(s, key, window.scrollY); });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) window.cancelAnimationFrame(raf); };
  }, [key, ready]);

  // Restauration : une fois la liste chargée, après le retour en haut automatique de la navigation.
  useEffect(() => {
    const s = store();
    if (!s || !ready) return;
    const y = takeReturnPosition(s, key);
    if (y === null) return;
    let cancelled = false;
    const jump = () => {
      if (cancelled) return;
      const root = document.documentElement;
      const previous = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto'; // défilement immédiat (la feuille de style impose « smooth »)
      window.scrollTo(0, y);
      root.style.scrollBehavior = previous;
    };
    // Plusieurs essais : images et cartes finissent de s'afficher juste après le chargement.
    const timers = [0, 80, 250].map((ms) => window.setTimeout(() => window.requestAnimationFrame(jump), ms));
    return () => { cancelled = true; timers.forEach((t) => window.clearTimeout(t)); };
  }, [key, ready]);

  return useCallback(() => { const s = store(); if (s) { savePosition(s, key, window.scrollY); markReturning(s, key); } }, [key]);
}

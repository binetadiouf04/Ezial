import { useCallback, useEffect, useState } from 'react';

// État du message « il manque… » (components/AttentionNotice.tsx) et défilement jusqu'au champ à corriger.
const VISIBLE_MS = 7000;

export interface Notice { id: number; text: string }

/** Fait défiler jusqu'à l'élément à corriger ; `focus` place aussi le curseur dans son champ. */
export function goToProblem(selector: string, focus = false): void {
  // Après l'affichage du message d'erreur, pour viser la bonne hauteur.
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (focus) el.querySelector<HTMLElement>('input, select, textarea')?.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  }, 60);
}

export function useAttentionNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const show = useCallback((text: string) => setNotice((prev) => ({ id: (prev?.id ?? 0) + 1, text })), []);
  const hide = useCallback(() => setNotice(null), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return { notice, show, hide };
}

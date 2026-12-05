import { useEffect, useRef } from 'react';

// Bouton « retour » d'Android (et geste retour des navigateurs) : quand un
// menu, un tiroir ou une fenêtre plein écran est ouvert, le retour doit le
// FERMER, pas quitter la page en dessous (constaté en émulation Android le
// 5 déc. 2026 : le menu ouvert, « retour » ramenait à la page précédente).
//
// À l'ouverture, une étape est ajoutée à l'historique sur la même adresse
// (même rang ezialIdx : la mémoire du défilement et le bouton « Retour » du
// site ne voient aucune nouvelle page). « Retour » la retire : la fenêtre se
// ferme. Fermée par l'interface (croix, fond, bouton), l'étape est retirée
// aussi ; si une navigation l'a déjà remplacée (navigate pendant que le menu
// est ouvert), rien n'est retiré.

export const OVERLAY_KEY = 'ezialOverlay';

/** Vrai si l'entrée d'historique courante est une étape de fenêtre ouverte (navigate la remplace alors au lieu d'empiler). */
export function isOverlayHistoryEntry(): boolean {
  const state = window.history.state as Record<string, unknown> | null;
  return typeof state?.[OVERLAY_KEY] === 'string';
}

export function useBackToClose(open: boolean, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return;
    const token = Math.random().toString(36).slice(2);
    const current = (window.history.state as Record<string, unknown> | null) ?? {};
    window.history.pushState({ ...current, [OVERLAY_KEY]: token }, '', window.location.href);
    let closedByBack = false;
    const onPop = () => {
      const state = window.history.state as Record<string, unknown> | null;
      if (state?.[OVERLAY_KEY] !== token) {
        closedByBack = true;
        closeRef.current();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      const state = window.history.state as Record<string, unknown> | null;
      if (!closedByBack && state?.[OVERLAY_KEY] === token) window.history.back();
    };
  }, [open]);
}

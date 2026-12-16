// Navigation de la galerie de la fiche produit — code pur (sans React), testé
// par src/lib/galleryNav.test.mjs. Le composant src/components/ProductGallery.tsx
// s'en sert.
//
// Demande du 15 déc. 2026 : aucun défilement automatique (ni minuterie, ni
// passage au média suivant à la fin d'une vidéo). On ne change de photo que par
// un geste de la personne : balayage sur mobile et tablette, flèches, vignettes,
// points ou touches ← → sur ordinateur.

/** Glissement horizontal minimal (px) pour changer de média. */
export const GALLERY_SWIPE_MIN_PX = 40;

/** Index ramené dans [0, count[ en bouclant (précédent depuis le premier = dernier). */
export function wrapIndex(index: number, count: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(count) || count <= 0) return 0;
  const n = Math.trunc(count);
  return ((Math.trunc(index) % n) + n) % n;
}

/**
 * Sens d'un balayage d'après le déplacement du doigt entre le début et la fin du
 * geste : -1 = média précédent (doigt vers la droite), 1 = média suivant (doigt
 * vers la gauche), 0 = rien (geste trop court, ou surtout vertical : la page
 * défile, la galerie ne bouge pas).
 */
export function swipeStep(dx: number, dy: number, minPx: number = GALLERY_SWIPE_MIN_PX): -1 | 0 | 1 {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
  if (Math.abs(dx) < minPx) return 0;
  if (Math.abs(dy) > Math.abs(dx)) return 0;
  return dx > 0 ? -1 : 1;
}

/** Touche clavier → pas de navigation (flèches gauche/droite seulement). */
export function keyStep(key: string): -1 | 0 | 1 {
  if (key === 'ArrowLeft') return -1;
  if (key === 'ArrowRight') return 1;
  return 0;
}

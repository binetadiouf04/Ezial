// Défilement automatique des photos sur les cartes produits — code pur (sans
// React), testé par src/lib/cardAutoSwipeCore.test.mjs. Le composant
// src/components/ProductCard.tsx s'en sert.
//
// Demande du 1er déc. 2026 : quand un produit a plusieurs photos, elles
// défilent toutes seules sur sa carte, « de façon cohérente, pas tout en même
// temps ».
// Retour du 2 déc. 2026 (vidéo : « ça fait mal aux yeux », puis « une photo à
// la fois ») : UNE SEULE carte s'anime à la fois sur l'écran. Elle montre ses
// photos (une toutes les 2,2 s, fondu doux), revient à sa photo principale,
// puis passe la main à la carte suivante (de haut en bas, de gauche à droite),
// après une courte pause. Chaque carte ne fait qu'un tour : une fois toutes les
// cartes visibles passées, plus rien ne bouge jusqu'à ce que de nouvelles
// cartes arrivent à l'écran.
// Puis (même jour) « ça prend trop de temps, ça peut être rapide, mais une à la
// fois » : 1,3 s par photo, 0,4 s de passage de main, fondu court. Et « on doit
// pouvoir swiper sans cliquer sur la fiche » : un glissement horizontal du doigt
// (ou de la souris) sur la photo change de photo sans ouvrir le produit.
// - 4 photos au plus, des photos seulement (jamais de vidéo).

export const MAX_CARD_SLIDES = 4;
/** Temps d'affichage de chaque photo de la carte qui a la main. */
export const SPOTLIGHT_SWAP_MS = 1300;
/** Pause avant que la carte suivante prenne la main (et au premier affichage). */
export const HANDOVER_PAUSE_MS = 400;
/** Glissement minimal (px) pour changer de photo à la main. */
export const SWIPE_MIN_PX = 30;

type MediaItem = { url?: string | null; type?: string | null; thumbnailUrl?: string | null };

const isUsableUrl = (u: unknown): u is string => typeof u === 'string' && u.trim() !== '';

/** Photos qui défilent sur la carte : la première est exactement celle
 * affichée aujourd'hui (miniature dédiée, sinon images[0]) ; les suivantes
 * prennent leur propre miniature quand elle existe (media[i].thumbnailUrl),
 * sinon la photo pleine taille. Vidéos exclues, doublons retirés, 4 au plus. */
export function cardSlides(product: { images?: readonly unknown[] | null; media?: readonly MediaItem[] | null; thumbnailUrl?: string | null }): string[] {
  const images = (product.images ?? []).filter(isUsableUrl);
  const first = isUsableUrl(product.thumbnailUrl) ? product.thumbnailUrl : images[0];
  if (!first) return [];
  // Photos de la galerie, dans l'ordre (la principale en tête), sans vidéo.
  const photos: { url: string; thumb?: string }[] = Array.isArray(product.media) && product.media.length > 0
    ? product.media
        .filter((m) => m && m.type !== 'video' && isUsableUrl(m.url))
        .map((m) => ({ url: m.url as string, thumb: isUsableUrl(m.thumbnailUrl) ? m.thumbnailUrl : undefined }))
    : images.map((url) => ({ url }));
  const out = [first];
  const seen = new Set<string>([first]);
  if (images[0]) seen.add(images[0]);
  if (photos[0]) seen.add(photos[0].url);
  for (const p of photos.slice(1)) {
    if (out.length >= MAX_CARD_SLIDES) break;
    const src = p.thumb ?? p.url;
    if (seen.has(src) || seen.has(p.url)) continue;
    seen.add(src); seen.add(p.url);
    out.push(src);
  }
  return out;
}

/** Index suivant dans le cycle, en sautant les photos qui n'ont pas pu se
 * charger. Renvoie `current` s'il n'y a aucune autre photo utilisable. */
export function nextSlideIndex(current: number, count: number, failed: ReadonlySet<number> = new Set()): number {
  if (!Number.isInteger(count) || count < 2) return 0;
  const from = Number.isInteger(current) && current >= 0 && current < count ? current : 0;
  for (let step = 1; step < count; step++) {
    const i = (from + step) % count;
    if (!failed.has(i)) return i;
  }
  return from;
}

/** Index précédent dans le cycle (glissement vers la droite), photos en échec sautées. */
export function prevSlideIndex(current: number, count: number, failed: ReadonlySet<number> = new Set()): number {
  if (!Number.isInteger(count) || count < 2) return 0;
  const from = Number.isInteger(current) && current >= 0 && current < count ? current : 0;
  for (let step = 1; step < count; step++) {
    const i = (from - step + count * step) % count;
    if (!failed.has(i)) return i;
  }
  return from;
}

/** Geste de glissement : « next » vers la gauche, « prev » vers la droite, null
 * si le geste est trop court ou surtout vertical (défilement de la page). */
export function swipeDirection(dx: number, dy: number, minPx: number = SWIPE_MIN_PX): 'next' | 'prev' | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) < minPx || Math.abs(dx) <= Math.abs(dy) * 1.2) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** Le défilement ne tourne que si tout est réuni. */
export function shouldAutoSwipe(s: { slideCount: number; visible: boolean; pageVisible: boolean; paused: boolean; reducedMotion: boolean }): boolean {
  return s.slideCount >= 2 && s.visible && s.pageVisible && !s.paused && !s.reducedMotion;
}

/** Un seul tour : la carte s'arrête dès qu'elle est revenue à sa photo
 * principale après avoir montré les autres. */
export function shouldStopAfter(swapsDone: number, index: number, count: number): boolean {
  return count >= 2 && swapsDone >= count && index === 0;
}

/** Carte qui prend la main : la plus haute à l'écran, puis la plus à gauche
 * (même rangée à 24 px près). null s'il n'y a aucune candidate. */
export function pickNextCard<K>(candidates: readonly { key: K; top: number; left: number }[]): K | null {
  let best: { key: K; top: number; left: number } | null = null;
  for (const c of candidates) {
    if (!Number.isFinite(c.top) || !Number.isFinite(c.left)) continue;
    if (!best || c.top < best.top - 24 || (Math.abs(c.top - best.top) <= 24 && c.left < best.left)) best = c;
  }
  return best ? best.key : null;
}

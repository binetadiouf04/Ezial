// Défilement automatique des photos sur les cartes produits — code pur (sans
// React), testé par src/lib/cardAutoSwipeCore.test.mjs. Le composant
// src/components/ProductCard.tsx s'en sert.
//
// Demande du 1er déc. 2026 : quand un produit a plusieurs photos, elles
// défilent toutes seules sur sa carte, « de façon cohérente, pas tout en même
// temps ». D'où :
// Retour du 2 déc. 2026 (« ça fait mal aux yeux ») : rythme ralenti (9 à 13 s),
// une seule photo qui change à la fois sur tout l'écran (3 s d'écart au moins),
// fondu plus doux, et un seul tour des photos par carte avant de revenir à la
// photo principale et de s'arrêter (`shouldStopAfter`).
// - un rythme propre à chaque carte, stable d'une visite à
//   l'autre car dérivé de l'identifiant du produit (jamais du hasard) ;
// - un décalage de départ propre à chaque carte, pour que des cartes qui
//   apparaissent ensemble à l'écran ne changent pas de photo en bloc ;
// - un écart minimal entre deux changements, toutes cartes confondues
//   (`spacingDelay`) : même si deux rythmes coïncident, les photos changent
//   l'une après l'autre ;
// - 4 photos au plus, des photos seulement (jamais de vidéo).

export const MAX_CARD_SLIDES = 4;
export const MIN_INTERVAL_MS = 9000;
export const MAX_INTERVAL_MS = 13000;
/** Décalage supplémentaire du premier changement, en plus du rythme. */
export const MAX_START_OFFSET_MS = 6000;
/** Écart minimal entre deux changements de photo, toutes cartes confondues. */
export const MIN_GLOBAL_GAP_MS = 3000;

type MediaItem = { url?: string | null; type?: string | null; thumbnailUrl?: string | null };

/** Hachage FNV-1a 32 bits : déterministe, même résultat sur tous les appareils. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  const s = String(id ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Rythme (intervalle entre deux photos) et décalage du premier changement,
 * stables pour un même produit et distincts d'un produit à l'autre. */
export function swipeTiming(id: string): { intervalMs: number; startDelayMs: number } {
  const h = hashId(id);
  const intervalMs = MIN_INTERVAL_MS + (h % (MAX_INTERVAL_MS - MIN_INTERVAL_MS + 1));
  // Bits de poids fort : indépendants de ceux qui ont fixé le rythme.
  const offset = Math.floor(((h >>> 16) / 0x10000) * MAX_START_OFFSET_MS);
  return { intervalMs, startDelayMs: intervalMs + offset };
}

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

/** Attente avant de pouvoir changer de photo pour respecter l'écart minimal
 * avec le dernier changement de n'importe quelle carte (0 = tout de suite). */
export function spacingDelay(now: number, lastSwapAt: number | null, minGap: number = MIN_GLOBAL_GAP_MS): number {
  if (lastSwapAt === null || !Number.isFinite(lastSwapAt) || !Number.isFinite(now)) return 0;
  const elapsed = now - lastSwapAt;
  if (elapsed < 0) return 0; // horloge revenue en arrière : ne jamais bloquer
  return elapsed >= minGap ? 0 : minGap - elapsed;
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

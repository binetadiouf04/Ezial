import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import SmartImage from './SmartImage';
import ProductVideo from './ProductVideo';
import { keyStep, swipeStep, wrapIndex } from '@/lib/galleryNav';

// Galerie de la fiche produit (demande du 15 déc. 2026) :
// - AUCUN défilement automatique : ni minuterie, ni passage au média suivant à
//   la fin d'une vidéo. Le média affiché ne change que par un geste de la
//   personne (test : src/lib/galleryNav.test.mjs vérifie aussi ce fichier) ;
// - mobile et tablette : balayage du doigt + points de position ;
// - ordinateur : flèches précédent / suivant toujours visibles, vignettes, et
//   touches ← → quand la galerie a le focus.

export interface GalleryMediaItem {
  url: string;
  type: 'image' | 'video';
  /** The photo's own small 240x300 crop, when one exists — used for the
   * thumbnail strip below so it never downloads N full-size gallery images
   * (~80-200 Ko each) just to render N 56px squares. Falls back to `url`. */
  thumbnailUrl?: string;
}

// Responsive at every width, not just "mobile vs desktop": a fixed
// aspect-ratio (kept identical across breakpoints for visual consistency)
// combined with a max-height cap means the box never grows into a huge
// height just because it has more available width — the exact failure mode
// reported on iPad. object-cover guarantees the 4:5 box is always
// completely filled — no letterbox band on either side — for both a
// freshly-cropped (exactly 4:5) photo and a legacy photo whose stored file
// isn't exactly 4:5; ImageCropModal is what actually chooses what gets
// shown before that crop, so nothing is lost that the vendor didn't
// already frame out.
export default function ProductGallery({ media, alt, focusIndex }: { media: GalleryMediaItem[]; alt: string; focusIndex?: number }) {
  const [active, setActive] = useState(0);
  // Le client vient de choisir une couleur : on montre sa photo (geste de la personne, jamais automatique).
  const [lastFocus, setLastFocus] = useState<number | undefined>(undefined);
  if (focusIndex !== lastFocus) {
    setLastFocus(focusIndex);
    if (focusIndex !== undefined && focusIndex >= 0 && focusIndex < media.length) setActive(focusIndex);
  }
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const count = media.length;
  const current = media[active] ?? media[0];

  const goTo = (i: number) => setActive(wrapIndex(i, count));
  // Couverture des vidéos : la première photo du produit (déjà chargée par la
  // fiche dans la plupart des cas). Voir ProductVideo.
  const firstPhotoIndex = media.findIndex((m) => m.type === 'image');
  const firstPhoto = firstPhotoIndex >= 0 ? media[firstPhotoIndex] : undefined;

  // Same safe swipe technique as HeroCarousel: only compares touchstart to
  // touchend, never touches touchmove or preventDefault, so a vertical
  // scroll gesture is never intercepted — only a genuine, mostly horizontal
  // swipe changes the active slide (photo or video alike).
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) { touchStart.current = null; return; }
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || count < 2) return;
    const t = e.changedTouches[0];
    const step = swipeStep(t.clientX - start.x, t.clientY - start.y);
    if (step !== 0) goTo(active + step);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    // Dans les commandes de la vidéo, ← → servent à avancer / reculer la lecture.
    if (count < 2 || (e.target as HTMLElement).tagName === 'VIDEO') return;
    const step = keyStep(e.key);
    if (step === 0) return;
    e.preventDefault();
    goTo(active + step);
  };

  if (!current) return null;

  return (
    <div className="mx-auto w-full sm:max-w-[480px] lg:mx-0 lg:max-w-[540px]">
      <div
        className="relative w-full overflow-hidden rounded-lg bg-cream aspect-[4/5] max-h-[66vh] sm:max-h-[600px] lg:max-h-[675px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
        role="region"
        aria-roledescription="galerie"
        aria-label={`Photos et vidéo : ${alt} (${active + 1} sur ${count})`}
        tabIndex={count > 1 ? 0 : undefined}
        onKeyDown={onKeyDown}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onTouchCancel={() => { touchStart.current = null; }}
      >
        {current.type === 'video' ? (
          <ProductVideo
            key={active}
            src={current.url}
            poster={current.thumbnailUrl ?? firstPhoto?.url}
            title={alt}
            onShowPhotos={firstPhotoIndex >= 0 ? () => setActive(firstPhotoIndex) : undefined}
          />
        ) : (
          <>
            {/* The small crop (already in the browser from the product card) is shown,
               blurred, right away while the full photo downloads: the page never
               shows an empty box. The full photo then fades in over it. */}
            {current.thumbnailUrl && (
              <img src={current.thumbnailUrl} alt="" aria-hidden="true" decoding="async" className="absolute inset-0 h-full w-full scale-110 object-cover blur-md" />
            )}
            <SmartImage key={active} src={current.url} alt={alt} width={960} height={1200} className="relative h-full w-full object-cover fade-in" loading="eager" fetchPriority={active === 0 ? 'high' : undefined} />
          </>
        )}

        {count > 1 && (
          <>
            {/* Flèches : visibles en permanence dès la tablette et sur ordinateur
               (pas seulement au survol) ; sur téléphone, le balayage suffit. */}
            <button
              type="button"
              onClick={() => goTo(active - 1)}
              aria-label="Photo ou vidéo précédente"
              className="absolute left-2 top-1/2 z-[1] hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-burgundy shadow-md ring-1 ring-ink/10 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy sm:flex"
            >
              <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => goTo(active + 1)}
              aria-label="Photo ou vidéo suivante"
              className="absolute right-2 top-1/2 z-[1] hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-burgundy shadow-md ring-1 ring-ink/10 transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy sm:flex"
            >
              <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {/* Position (en haut à gauche : jamais sur les commandes de la vidéo). */}
            <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-ink backdrop-blur" aria-hidden="true">
              {active + 1}/{count}
            </div>
            {/* Points de position sur téléphone (le balayage change de média),
               masqués pendant une vidéo pour ne pas gêner ses commandes. */}
            {current.type !== 'video' && (
              <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center gap-1.5 sm:hidden" aria-hidden="true">
                {media.map((_, i) => (
                  <span key={i} className={`h-1.5 rounded-full transition-all ${i === active ? 'w-4 bg-burgundy ring-1 ring-white' : 'w-1.5 bg-white/90 ring-1 ring-ink/15'}`} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Discreet thumbnail strip — hidden on phone (no room, no value at
         that size), shown from sm+ where it genuinely helps navigation. */}
      {count > 1 && (
        <div className="mt-2.5 hidden gap-2 overflow-x-auto no-scrollbar sm:flex">
          {media.map((item, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setActive(i)}
              aria-label={item.type === 'video' ? 'Voir la vidéo' : `Voir la photo ${media.slice(0, i + 1).filter((m) => m.type === 'image').length}`}
              aria-current={active === i ? 'true' : undefined}
              className={`relative flex-shrink-0 overflow-hidden rounded-md border-2 transition-colors ${active === i ? 'border-burgundy' : 'border-transparent hover:border-ink/20'}`}
            >
              {item.type === 'video' ? (
                <div className="relative flex h-16 w-[52px] items-center justify-center bg-ink/5">
                  {(item.thumbnailUrl || firstPhoto) && <SmartImage src={item.thumbnailUrl || firstPhoto?.thumbnailUrl || firstPhoto?.url || ''} alt="" width={240} height={300} className="absolute inset-0 h-full w-full object-cover opacity-70" />}
                  <Play size={16} fill="currentColor" className="relative text-burgundy" />
                </div>
              ) : (
                <SmartImage src={item.thumbnailUrl || item.url} alt="" width={240} height={300} className="h-16 w-[52px] object-cover" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

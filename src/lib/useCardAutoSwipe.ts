import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { nextSlideIndex, shouldAutoSwipe, shouldStopAfter, spacingDelay, swipeTiming } from './cardAutoSwipeCore';

// Défilement automatique des photos d'une carte produit (ProductCard).
// Règles pures (rythme, décalage, ordre, plafond de 4 photos) :
// src/lib/cardAutoSwipeCore.ts. Ici, seulement les conditions du navigateur :
// - carte visible à au moins 60 % (IntersectionObserver) ;
// - onglet visible (document.visibilityState) ;
// - pause au survol de la souris et pendant un toucher ;
// - aucun défilement si l'appareil demande moins d'animations
//   (prefers-reduced-motion) ;
// - la photo suivante est téléchargée et décodée AVANT d'être montrée : jamais
//   d'image vide ni de flash ; une photo qui ne se charge pas est sautée ;
// - un seul minuteur par carte, et seulement tant que la carte défile.

// Dernier changement de photo, toutes cartes confondues : deux cartes ne
// changent jamais de photo au même instant (écart minimal, voir spacingDelay).
let lastSwapAt: number | null = null;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function pageIsVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

export function useCardAutoSwipe(productId: string, slides: string[]) {
  const count = slides.length;
  const slidesKey = slides.join('\n');
  const { intervalMs, startDelayMs } = useMemo(() => swipeTiming(productId), [productId]);

  const containerRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  // Photo affichée juste avant : sert au fondu du retour à la première photo.
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  // Photos prêtes à l'affichage (téléchargées et décodées) ; la première est
  // celle de la carte, gérée comme aujourd'hui par SmartImage.
  const [ready, setReady] = useState<ReadonlySet<number>>(() => new Set([0]));
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set());
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(pageIsVisible);
  const [hovered, setHovered] = useState(false);
  const [touching, setTouching] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);
  const startedRef = useRef(false);
  // Changements déjà faits : un seul tour des photos, puis la carte reste sur la principale.
  const swapsRef = useRef(0);
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const failedRef = useRef(failed);
  failedRef.current = failed;

  const enabled = count >= 2 && !reducedMotion;
  const active = shouldAutoSwipe({ slideCount: count, visible, pageVisible, paused: hovered || touching, reducedMotion });

  // Autre produit ou autres photos : on repart de la première (rien à faire
  // au montage : aucun rendu supplémentaire pour les cartes).
  const keyRef = useRef(slidesKey);
  useEffect(() => {
    if (keyRef.current === slidesKey) return;
    keyRef.current = slidesKey;
    setIndex(0); setPrevIndex(null);
    setReady(new Set([0])); setFailed(new Set());
    startedRef.current = false;
    swapsRef.current = 0;
  }, [slidesKey]);

  // Préférence « réduire les animations », suivie en direct.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Onglet masqué (autre application, écran verrouillé) : pause.
  useEffect(() => {
    if (!enabled) return;
    const onChange = () => setPageVisible(pageIsVisible());
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [enabled]);

  // Carte visible à au moins 60 % : seulement pour les cartes à plusieurs photos.
  useEffect(() => {
    const el = containerRef.current;
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') { setVisible(false); return; }
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting && entry.intersectionRatio >= 0.6);
    }, { threshold: [0, 0.6] });
    observer.observe(el);
    return () => observer.disconnect();
  }, [enabled]);

  // Préchargement de la photo suivante, uniquement pour une carte à l'écran.
  const upcoming = count >= 2 ? nextSlideIndex(index, count, failed) : 0;
  const upcomingSrc = slides[upcoming];
  useEffect(() => {
    if (!enabled || !visible || upcoming === index || ready.has(upcoming) || failed.has(upcoming) || !upcomingSrc) return;
    let cancelled = false;
    const img = new Image();
    img.decoding = 'async';
    const done = (ok: boolean) => {
      if (cancelled) return;
      if (ok && img.naturalWidth > 0) setReady((s) => new Set(s).add(upcoming));
      else setFailed((s) => new Set(s).add(upcoming));
    };
    img.onload = () => {
      // decode() garantit qu'aucune image à moitié dessinée n'apparaît.
      if (typeof img.decode === 'function') img.decode().then(() => done(true), () => done(img.naturalWidth > 0));
      else done(true);
    };
    img.onerror = () => done(false);
    img.src = upcomingSrc;
    return () => { cancelled = true; img.onload = null; img.onerror = null; };
  }, [enabled, visible, upcoming, upcomingSrc, index, ready, failed]);

  // Un seul minuteur par carte, recréé après chaque changement de photo.
  useEffect(() => {
    if (!active || shouldStopAfter(swapsRef.current, index, count)) return;
    let timer: number | undefined;
    const tick = () => {
      const target = nextSlideIndex(index, count, failedRef.current);
      // Photo suivante pas encore prête (connexion lente) : on retente au
      // prochain battement, sans jamais afficher d'image vide.
      if (target === index || !readyRef.current.has(target)) { timer = window.setTimeout(tick, intervalMs); return; }
      const wait = spacingDelay(Date.now(), lastSwapAt);
      if (wait > 0) { timer = window.setTimeout(tick, wait); return; }
      lastSwapAt = Date.now();
      swapsRef.current += 1;
      setPrevIndex(index);
      setIndex(target);
    };
    timer = window.setTimeout(tick, startedRef.current ? intervalMs : startDelayMs);
    startedRef.current = true;
    return () => window.clearTimeout(timer);
  }, [active, index, count, intervalMs, startDelayMs]);

  // Souris : pause au survol. Doigt : pause pendant le toucher (un défilement
  // de la page annule le toucher : pointercancel). Le clic garde son effet.
  const handlers = enabled ? {
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType === 'mouse') setHovered(true); },
    onPointerLeave: (e: PointerEvent) => { if (e.pointerType === 'mouse') setHovered(false); },
    onPointerDown: (e: PointerEvent) => { if (e.pointerType !== 'mouse') setTouching(true); },
    onPointerUp: () => setTouching(false),
    onPointerCancel: () => setTouching(false),
  } : {};

  return { containerRef, index, prevIndex, ready, failed, enabled, handlers };
}

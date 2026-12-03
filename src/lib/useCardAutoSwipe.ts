import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { HANDOVER_PAUSE_MS, SPOTLIGHT_SWAP_MS, nextSlideIndex, pickNextCard, shouldAutoSwipe, shouldStopAfter } from './cardAutoSwipeCore';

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
// - une seule carte anime ses photos à la fois sur tout l écran (coordinateur ci-dessous).

// Coordinateur commun à toutes les cartes : UNE SEULE carte a la main à la fois.
// Une carte candidate (visible, plusieurs photos, pas en pause, tour pas encore
// fait) s'inscrit ; la plus haute à l'écran (puis la plus à gauche) prend la
// main après une courte pause, montre ses photos, puis la rend.
type Candidate = { el: HTMLElement; grant: (on: boolean) => void };
const candidates = new Map<symbol, Candidate>();
let owner: symbol | null = null;
let pickTimer: number | undefined;

function schedulePick() {
  if (owner || pickTimer !== undefined || typeof window === 'undefined') return;
  pickTimer = window.setTimeout(() => {
    pickTimer = undefined;
    if (owner) return;
    const next = pickNextCard([...candidates].map(([key, c]) => {
      const r = c.el.getBoundingClientRect();
      return { key, top: r.top, left: r.left };
    }));
    if (!next) return;
    owner = next;
    candidates.get(next)?.grant(true);
  }, HANDOVER_PAUSE_MS);
}

function joinSpotlight(key: symbol, el: HTMLElement, grant: (on: boolean) => void) {
  candidates.set(key, { el, grant });
  schedulePick();
}

function leaveSpotlight(key: symbol) {
  candidates.delete(key);
  if (owner === key) { owner = null; schedulePick(); }
}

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
  const keyRef = useRef<symbol>(Symbol(productId));
  const [hasTurn, setHasTurn] = useState(false);
  // Tour terminé : la carte reste sur sa photo principale et ne redemande pas la main.
  const [finished, setFinished] = useState(false);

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
  const slidesKeyRef = useRef(slidesKey);
  useEffect(() => {
    if (slidesKeyRef.current === slidesKey) return;
    slidesKeyRef.current = slidesKey;
    setIndex(0); setPrevIndex(null);
    setReady(new Set([0])); setFailed(new Set());
    swapsRef.current = 0;
    setFinished(false);
  }, [slidesKey]);

  // Candidate tant que tout est réuni et que son tour n'est pas fait ; sinon elle
  // se retire (et rend la main si elle l'avait : la carte suivante prend le relais).
  const candidate = active && !finished;
  useEffect(() => {
    const el = containerRef.current;
    const key = keyRef.current;
    if (!candidate || !el) return;
    joinSpotlight(key, el, setHasTurn);
    return () => { leaveSpotlight(key); setHasTurn(false); };
  }, [candidate]);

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

  // Carte qui a la main : une photo toutes les SPOTLIGHT_SWAP_MS ; une fois revenue
  // à sa photo principale, son tour est fini et elle rend la main.
  useEffect(() => {
    if (!hasTurn || !candidate) return;
    if (shouldStopAfter(swapsRef.current, index, count)) { setFinished(true); return; }
    let timer: number | undefined;
    const tick = () => {
      const target = nextSlideIndex(index, count, failedRef.current);
      if (target === index) { setFinished(true); return; }
      // Photo suivante pas encore prête (connexion lente) : on retente un peu plus tard.
      if (!readyRef.current.has(target)) { timer = window.setTimeout(tick, 600); return; }
      swapsRef.current += 1;
      setPrevIndex(index);
      setIndex(target);
    };
    timer = window.setTimeout(tick, SPOTLIGHT_SWAP_MS);
    return () => window.clearTimeout(timer);
  }, [hasTurn, candidate, index, count]);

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

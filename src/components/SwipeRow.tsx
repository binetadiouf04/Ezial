import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const AUTO_DELAY_MS = 3500;

/**
 * Rangée horizontale (accueil, fiche produit) : deux grandes flèches aux extrémités (téléphone compris), un
 * défilement automatique lent (une carte toutes les 3,5 s, en pause dès que la personne touche ou survole la
 * rangée, désactivé si « réduire les animations » est demandé), et un dégradé sur le bord droit.
 */
export default function SwipeRow({ children, fadeFrom = 'from-white', auto = true }: { children: ReactNode; fadeFrom?: string; auto?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);

  const update = () => {
    const el = ref.current;
    if (!el) return;
    setAtStart(el.scrollLeft <= 8);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 8);
  };
  const cardStep = () => {
    const el = ref.current;
    const first = el?.firstElementChild as HTMLElement | null;
    return first ? first.offsetWidth + 16 : 240;
  };
  const scrollBy = (dir: number) => ref.current?.scrollBy({ left: dir * cardStep(), behavior: 'smooth' });

  useEffect(() => {
    update();
    if (!auto || typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      const el = ref.current;
      if (!el || paused.current || document.hidden) return;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 8) el.scrollTo({ left: 0, behavior: 'smooth' });
      else el.scrollBy({ left: cardStep(), behavior: 'smooth' });
    }, AUTO_DELAY_MS);
    return () => window.clearInterval(id);
  }, [auto]);

  const pause = () => { paused.current = true; };

  // Ordinateur : on peut aussi faire glisser la rangée avec la souris (le tactile et le pavé tactile
  // défilent déjà tout seuls). Un glissé ne déclenche jamais le clic sur une fiche produit.
  const drag = useRef({ active: false, moved: false, startX: 0, startLeft: 0 });
  const [dragging, setDragging] = useState(false);
  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !ref.current) return;
    const el = ref.current;
    drag.current = { active: true, moved: false, startX: e.clientX, startLeft: el.scrollLeft };
    const move = (ev: MouseEvent) => {
      const d = drag.current;
      if (!d.active) return;
      const dx = ev.clientX - d.startX;
      if (!d.moved && Math.abs(dx) > 5) { d.moved = true; el.style.scrollSnapType = 'none'; setDragging(true); }
      if (d.moved) { el.scrollLeft = d.startLeft - dx; ev.preventDefault(); }
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      drag.current.active = false;
      el.style.scrollSnapType = '';
      setDragging(false);
      if (drag.current.moved) window.setTimeout(() => { drag.current.moved = false; }, 0);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const arrow = 'absolute top-[38%] z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-burgundy shadow-md ring-1 ring-black/5 transition-opacity';
  return (
    <div className="relative" onPointerDown={pause} onMouseEnter={pause} onFocus={pause}>
      <div
        ref={ref}
        onScroll={update}
        onMouseDown={onMouseDown}
        onClickCapture={(e) => { if (drag.current.moved) { e.preventDefault(); e.stopPropagation(); } }}
        onDragStart={(e) => e.preventDefault()}
        className={`no-scrollbar flex gap-4 overflow-x-auto pb-2 lg:cursor-grab ${dragging ? 'cursor-grabbing select-none' : 'snap-x snap-mandatory'}`}
      >
        {children}
      </div>
      {!atEnd && fadeFrom && <div aria-hidden="true" className={`pointer-events-none absolute right-0 top-0 h-full w-12 bg-gradient-to-l ${fadeFrom} to-transparent`} />}
      <button type="button" onClick={() => { pause(); scrollBy(-1); }} aria-label="Précédent"
        className={`${arrow} left-1 sm:-left-3 ${atStart ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
        <ChevronLeft size={24} strokeWidth={2.25} />
      </button>
      <button type="button" onClick={() => { pause(); scrollBy(1); }} aria-label="Suivant"
        className={`${arrow} right-1 sm:-right-3 ${atEnd ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
        <ChevronRight size={24} strokeWidth={2.25} />
      </button>
    </div>
  );
}

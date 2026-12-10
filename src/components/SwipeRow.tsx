import { useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Rangée horizontale qui se fait glisser (accueil, fiche produit) : la carte suivante dépasse à droite, un
 * dégradé sur le bord et l'indication « Faites glisser » (téléphone et tablette, masquée dès le premier
 * glissement) montrent qu'il y a d'autres éléments. Flèches sur ordinateur.
 */
export default function SwipeRow({ children, step = 320, fadeFrom = 'from-white' }: { children: ReactNode; step?: number; fadeFrom?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    if (el.scrollLeft > 8) setScrolled(true);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 8);
  };
  const scrollBy = (dir: number) => ref.current?.scrollBy({ left: dir * step, behavior: 'smooth' });
  return (
    <div>
      <div className="relative">
        <div ref={ref} onScroll={onScroll} className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2">
          {children}
        </div>
        {!atEnd && <div aria-hidden="true" className={`pointer-events-none absolute right-0 top-0 h-full w-12 bg-gradient-to-l ${fadeFrom} to-transparent`} />}
        <button onClick={() => scrollBy(-1)} className="absolute -left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-white shadow-sm transition-shadow hover:shadow-md lg:flex" aria-label="Précédent">
          <ChevronLeft size={18} className="text-ink/60" />
        </button>
        <button onClick={() => scrollBy(1)} className="absolute -right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-white shadow-sm transition-shadow hover:shadow-md lg:flex" aria-label="Suivant">
          <ChevronRight size={18} className="text-ink/60" />
        </button>
      </div>
      {!scrolled && (
        <p className="mt-2 flex items-center justify-end gap-1 text-xs font-medium text-ink/50 lg:hidden" aria-hidden="true">
          Faites glisser <ChevronRight size={14} className="animate-swipe-hint" />
        </p>
      )}
    </div>
  );
}

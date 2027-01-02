import type { HomeCircleTile } from '@/data/categories';
import SmartImage from '@/components/SmartImage';
import { balancedColumns } from '@/lib/discoverGrid';

// Splits tiles round-robin across `rowCount` rows so no two rows end up
// holding the same set of categories (each tile lands in exactly one row).
function distributeIntoRows(tiles: HomeCircleTile[], rowCount: number): HomeCircleTile[][] {
  const rows: HomeCircleTile[][] = Array.from({ length: rowCount }, () => []);
  tiles.forEach((tile, i) => rows[i % rowCount].push(tile));
  return rows;
}

function DiscoverTile({ tile, onNavigate }: { tile: HomeCircleTile; onNavigate: (route: string) => void }) {
  return (
    <button onClick={() => onNavigate(tile.route)} className="group flex w-20 flex-shrink-0 flex-col items-center gap-2 md:w-24">
      <div className="relative aspect-square w-full overflow-hidden rounded-full bg-cream">
        <SmartImage src={tile.image} alt={tile.label} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
        <div className="absolute inset-0 bg-ink/0 transition-colors group-hover:bg-ink/10" />
      </div>
      <span className={`text-center text-[11px] font-medium leading-tight transition-colors md:text-xs ${tile.highlight ? 'text-burgundy font-semibold' : 'text-ink/80 group-hover:text-burgundy'}`}>{tile.label}</span>
    </button>
  );
}

// One infinite, seamless marquee row: the row's tiles are rendered twice
// back-to-back and the track animates by exactly -50% of its own width, so
// the loop point lines up perfectly with no visible jump or gap. Purely a
// CSS transform animation (never a scrollable/overflow-auto element), so it
// can never intercept or block the page's vertical touch-scroll.
function MarqueeRow({ tiles, direction, onNavigate }: { tiles: HomeCircleTile[]; direction: 'left' | 'right'; onNavigate: (route: string) => void }) {
  // Roughly constant visual speed regardless of how many tiles are in the
  // row (more tiles → a wider track → a longer duration to match).
  const durationSeconds = Math.max(22, tiles.length * 6);
  const doubled = [...tiles, ...tiles];

  return (
    // Fondu sur les bords : les ronds entrent et sortent en douceur au lieu d'être coupés net.
    <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,#000_28px,#000_calc(100%-28px),transparent)]">
      <div
        className={`marquee-track flex w-max gap-4 md:gap-5 ${direction === 'left' ? 'animate-marquee-left' : 'animate-marquee-right'}`}
        style={{ animationDuration: `${durationSeconds}s` }}
      >
        {doubled.map((tile, i) => (
          <DiscoverTile key={`${tile.id}-${i}`} tile={tile} onNavigate={onNavigate} />
        ))}
      </div>
    </div>
  );
}

// Tablette/ordinateur : grille statique, sans animation. Les lignes sont ÉQUILIBRÉES : au plus 8 ronds par
// ligne sur iPad portrait, 12 dès 1024 px (iPad paysage, ordinateur), et le nombre de ronds est réparti à
// parts égales entre les lignes (18 ronds = 3 × 6 sur iPad portrait, 2 × 9 sur ordinateur) au lieu de
// laisser une ligne presque vide. Les ronds prennent toute la largeur de leur colonne (cercles entiers,
// jamais rognés) et les libellés tiennent sur deux lignes au plus.
function GridTile({ tile, onNavigate }: { tile: HomeCircleTile; onNavigate: (route: string) => void }) {
  return (
    <button onClick={() => onNavigate(tile.route)} className="group flex basis-[calc(100%/var(--cols-md))] flex-col items-center gap-2 px-1.5 lg:basis-[calc(100%/var(--cols-lg))] lg:px-2">
      <div className="relative aspect-square w-full max-w-[7.5rem] overflow-hidden rounded-full bg-cream">
        <SmartImage src={tile.image} alt={tile.label} className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
        <div className="absolute inset-0 bg-ink/0 transition-colors group-hover:bg-ink/10" />
      </div>
      <span className={`line-clamp-2 min-h-[2.5em] text-center text-xs font-medium leading-tight transition-colors lg:text-[13px] ${tile.highlight ? 'text-burgundy font-semibold' : 'text-ink/80 group-hover:text-burgundy'}`}>{tile.label}</span>
    </button>
  );
}

function DiscoverGrid({ tiles, onNavigate }: { tiles: HomeCircleTile[]; onNavigate: (route: string) => void }) {
  const style = { '--cols-md': balancedColumns(tiles.length, 8), '--cols-lg': balancedColumns(tiles.length, 12) } as React.CSSProperties;
  return (
    <div className="flex flex-wrap justify-center gap-y-5" style={style}>
      {tiles.map((tile) => (
        <GridTile key={tile.id} tile={tile} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

// Pendant le chargement du catalogue : mêmes dimensions que les vrais ronds (libellés invisibles), sans image ni lien,
// pour que la suite de l'accueil ne soit pas poussée vers le bas quand ils arrivent.
export function DiscoverPlaceholder({ tiles }: { tiles: HomeCircleTile[] }) {
  const style = { '--cols-md': balancedColumns(tiles.length, 8), '--cols-lg': balancedColumns(tiles.length, 12) } as React.CSSProperties;
  return (
    <div aria-hidden="true">
      <div className="-mx-4 space-y-4 sm:-mx-6 md:hidden">
        {distributeIntoRows(tiles, 2).map((rowTiles, i) => (
          <div key={i} className="overflow-hidden">
            <div className="flex w-max gap-4">
              {rowTiles.map((tile) => (
                <div key={tile.id} className="flex w-20 flex-shrink-0 flex-col items-center gap-2">
                  <div className="aspect-square w-full rounded-full bg-cream" />
                  <span className="invisible text-center text-[11px] font-medium leading-tight">{tile.label}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="hidden md:block">
        <div className="flex flex-wrap justify-center gap-y-5" style={style}>
          {tiles.map((tile) => (
            <div key={tile.id} className="flex basis-[calc(100%/var(--cols-md))] flex-col items-center gap-2 px-1.5 lg:basis-[calc(100%/var(--cols-lg))] lg:px-2">
              <div className="aspect-square w-full max-w-[7.5rem] rounded-full bg-cream" />
              <span className="invisible line-clamp-2 min-h-[2.5em] text-center text-xs font-medium leading-tight lg:text-[13px]">{tile.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DiscoverMarquee({ tiles, onNavigate }: { tiles: HomeCircleTile[]; onNavigate: (route: string) => void }) {
  const mobileRows = distributeIntoRows(tiles, 2);

  return (
    <>
      {/* Mobile: 2 looping rows — first row left, second row right */}
      {/* Pleine largeur : le défilement va jusqu'aux bords de l'écran, pas seulement de la marge. */}
      <div className="-mx-4 space-y-4 sm:-mx-6 md:hidden">
        {mobileRows.map((rowTiles, i) => (
          <MarqueeRow key={i} tiles={rowTiles} direction={i % 2 === 0 ? 'left' : 'right'} onNavigate={onNavigate} />
        ))}
      </div>

      {/* Tablet/desktop: one dense static grid, no animation, no scroll */}
      <div className="hidden md:block">
        <DiscoverGrid tiles={tiles} onNavigate={onNavigate} />
      </div>
    </>
  );
}

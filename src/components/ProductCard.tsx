import { useMemo } from 'react';
import { OctagonX } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { shopPath } from '@/lib/shopUrl';
import type { Product } from '@/data/products';
import PriceDisplay from './PriceDisplay';
import Rating from './Rating';
import FavoriteButton from './FavoriteButton';
import { getShop } from '@/data/shops';
import SmartImage from './SmartImage';
import { productPath, productPublicPath } from '@/lib/productUrl';
import { discountPercent } from '@/data/products';
import { stockBadge } from '@/lib/stockBadge';
import { cardSlides } from '@/lib/cardAutoSwipeCore';
import { useCardAutoSwipe } from '@/lib/useCardAutoSwipe';

// inRow : carte dans une rangée horizontale — le glissement du doigt fait défiler la rangée
// (les photos continuent de tourner seules), au lieu de changer de photo.
export default function ProductCard({ product, priority = false, inRow = false, onSelect }: { product: Product; priority?: boolean; inRow?: boolean; /** Appelé au clic sur la carte (suivi « produit choisi »). */ onSelect?: () => void }) {
  const { navigate } = useApp();
  const shop = getShop(product.shopId);
  // Badge posé sur la photo : « Sold out » (stock nul) ou « Plus que X ! »
  // (1 à 3 unités, toutes variantes confondues) — voir src/lib/stockBadge.ts.
  // Un produit épuisé garde sa photo intacte : ni gris, ni transparence.
  const badge = stockBadge(product);
  const outOfStock = badge?.kind === 'out';
  // Promo réelle (ancien prix supérieur au prix) : pourcentage bien visible sur la photo.
  const disc = discountPercent(product.price, product.oldPrice);
  // Plusieurs photos : une seule carte à la fois les fait défiler (rapide), et on
  // peut les faire glisser du doigt sans ouvrir la fiche — voir
  // src/lib/cardAutoSwipeCore.ts et src/lib/useCardAutoSwipe.ts. Une carte à
  // une seule photo reste strictement identique.
  const slides = useMemo(() => cardSlides(product), [product]);
  const swipe = useCardAutoSwipe(product.id, slides);
  // Seule la couche qui change réellement (photo qui arrive, ou photo qui
  // s'efface au retour vers une précédente) a un fondu ; celles qu'elle
  // recouvre changent sans transition, à l'abri derrière elle.
  const fadingLayer = Math.max(swipe.index, swipe.prevIndex ?? 0);

  return (
    // A real href (not just an onClick) so Google's own rendering pass can
    // discover and follow this link to the product's static SEO page
    // (scripts/prerender-seo.mjs) — preventDefault keeps the click itself
    // on the existing in-app (hash) navigation, unchanged for visitors.
    <a href={productPublicPath(product)} onClick={(e) => { e.preventDefault(); onSelect?.(); navigate(productPath(product)); }} className="group block cursor-pointer">
      <div ref={swipe.containerRef} {...(inRow ? {} : swipe.handlers)} className={`relative aspect-[4/5] overflow-hidden rounded-xl bg-cream ${swipe.enabled && !inRow ? 'touch-pan-y select-none' : ''}`}>
        {/* The dedicated small crop when one exists (every photo uploaded
           since the thumbnail feature shipped) — never the full-size
           gallery image just to shrink it down in a small card. Falls back
           to the full-size image for any product whose primary photo
           predates this feature. */}
        <SmartImage
          src={product.thumbnailUrl || product.images[0]}
          alt={product.name}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          // contain, not cover: a cropped top/bottom used to cut off a tall
          // perfume bottle or a full-length outfit photo whenever its real
          // proportions didn't match this card's 4:5 box. The product stays
          // fully visible; bg-cream on the wrapper is the neutral fill for
          // whatever space that leaves around it.
          className="h-full w-full object-contain transition-transform duration-700 group-hover:scale-105"
        />
        {/* Photos suivantes, empilées au-dessus de la première avec le même
           cadrage ; chacune n'est montée qu'une fois téléchargée et décodée
           (jamais d'image vide), sur fond crème opaque pour un vrai fondu
           enchaîné même quand les proportions diffèrent. */}
        {swipe.enabled && slides.map((src, i) => (i === 0 || !swipe.ready.has(i) ? null : (
          <div key={src} aria-hidden="true" className={`pointer-events-none absolute inset-0 ${i <= swipe.index ? 'opacity-100' : 'opacity-0'} ${i === fadingLayer ? 'transition-opacity duration-500 ease-in-out' : ''}`}>
            <SmartImage
              src={src}
              alt=""
              loading="eager"
              className="h-full w-full bg-cream object-contain transition-transform duration-700 group-hover:scale-105"
            />
          </div>
        )))}
        <div className="absolute right-2.5 top-2.5"><FavoriteButton productId={product.id} /></div>
        {disc && !outOfStock && (
          <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-full bg-burgundy-ruby px-2.5 py-1 text-xs font-bold leading-none text-white shadow-sm">-{disc} %</span>
        )}
        {product.isNew && !product.isPromo && !disc && <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink">Nouveau</span>}
        {/* Discret, en bas à gauche : ne masque pas le produit. */}
        {badge && (
          <span className={`pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold leading-none shadow-sm ${badge.kind === 'out' ? 'bg-burgundy-ruby py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-white' : 'bg-burgundy text-[10px] text-white'}`}>
            {badge.kind === 'out' && <OctagonX size={13} strokeWidth={2.5} aria-hidden="true" />}{badge.label}
          </span>
        )}
        {/* Points discrets en bas à droite : le badge de stock occupe le bas
           à gauche, le cœur le haut à droite. */}
        {swipe.enabled && (
          <div aria-hidden="true" className="pointer-events-none absolute bottom-2.5 right-2.5 flex gap-1">
            {slides.map((src, i) => (swipe.failed.has(i) ? null : (
              <span key={src} className={`h-1.5 w-1.5 rounded-full shadow-sm transition-colors duration-500 ${i === swipe.index ? 'bg-white' : 'bg-white/50'}`} />
            )))}
          </div>
        )}
      </div>
      <div className="mt-2.5 space-y-1">
        <h3 className="text-sm font-medium text-ink leading-snug line-clamp-2 group-hover:text-burgundy transition-colors">{product.name}</h3>
        {/* preventDefault too, not just stopPropagation — now that the card
           itself is a real <a>, stopPropagation alone would stop the outer
           handler from running but NOT the browser's own default action of
           following that outer <a>'s href (defaultPrevented is only ever
           set by a handler that actually runs). */}
        {shop && <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(shopPath(shop)); }} title={shop.name} className="block max-w-full truncate text-left text-xs text-ink/50 hover:text-burgundy transition-colors">{shop.name}</button>}
        <PriceDisplay price={product.price} oldPrice={product.oldPrice} size="card" />
        {product.rating && product.reviewCount ? <Rating rating={product.rating} count={product.reviewCount} /> : null}
      </div>
    </a>
  );
}

import { useState } from 'react';
import { patternPreview } from '@/lib/patternPreview';

// Pastille ronde d'un motif / imprimé (fiche produit, et réutilisable côté
// vendeur). Affiche l'image du motif quand elle existe, sinon un aperçu dessiné
// d'après le nom (voir src/lib/patternPreview.ts). État sélectionné : anneau
// bordeaux bien visible. Option épuisée : traversée d'un trait, toujours
// cliquable (même règle que les pastilles de couleur).
//
// API :
//   <PatternSwatch name="Wax bleu" imageUrl={url?} selected soldOut onClick size="md" />
//   - name : nom du motif (sert d'étiquette accessible et choisit l'aperçu par défaut) ;
//   - imageUrl : image du motif (facultative) ; en cas d'échec de chargement,
//     l'aperçu par défaut reprend la place ;
//   - onClick absent : pastille décorative (aperçu seul, sans bouton).
//   - size : 'sm' (32 px), 'md' (40 px, par défaut), 'lg' (48 px), anneau compris ;
//   - <PatternSwatchPreview name imageUrl className /> : le rond d'aperçu seul
//     (taille donnée par className, ex. "h-6 w-6"), pour une liste ou un formulaire.

const SIZES = {
  sm: { outer: 'h-8 w-8', inner: 'h-6 w-6', bar: 'w-8' },
  md: { outer: 'h-10 w-10', inner: 'h-8 w-8', bar: 'w-10' },
  lg: { outer: 'h-12 w-12', inner: 'h-10 w-10', bar: 'w-12' },
} as const;

export type PatternSwatchSize = keyof typeof SIZES;

export function PatternSwatchPreview({ name, imageUrl, className = '' }: { name: string; imageUrl?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const preview = patternPreview(name);
  const showImage = Boolean(imageUrl) && !failed;
  return (
    <span
      aria-hidden="true"
      className={`block overflow-hidden rounded-full ring-1 ring-ink/15 ${className}`}
      style={showImage ? undefined : { background: preview.background, backgroundSize: preview.backgroundSize }}
    >
      {showImage && (
        <img src={imageUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      )}
    </span>
  );
}

export default function PatternSwatch({
  name,
  imageUrl,
  selected = false,
  soldOut = false,
  onClick,
  size = 'md',
}: {
  name: string;
  imageUrl?: string;
  selected?: boolean;
  soldOut?: boolean;
  onClick?: () => void;
  size?: PatternSwatchSize;
}) {
  const s = SIZES[size];
  const label = soldOut ? `${name} (épuisé)` : name;
  const ring = selected ? 'ring-2 ring-offset-2 ring-burgundy' : 'ring-1 ring-transparent hover:ring-ink/25';
  const content = (
    <>
      <PatternSwatchPreview name={name} imageUrl={imageUrl} className={s.inner} />
      {soldOut && <span aria-hidden="true" className={`pointer-events-none absolute left-1/2 top-1/2 h-[2px] ${s.bar} -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded-full bg-ink ring-1 ring-white`} />}
    </>
  );
  if (!onClick) {
    return <span title={label} className={`relative inline-flex flex-shrink-0 items-center justify-center rounded-full ${s.outer} ${ring}`}>{content}</span>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={selected}
      title={soldOut ? `${name} — épuisé` : name}
      className={`relative flex flex-shrink-0 items-center justify-center rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-burgundy-ruby ${s.outer} ${ring}`}
    >
      {content}
    </button>
  );
}

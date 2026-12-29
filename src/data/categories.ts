// "À découvrir" photos — 24 images provided by the user, bundled locally
// (not Supabase Storage: this section's admin UI was removed earlier in
// this engagement and its source of truth is this file) and pre-optimized
// to 400×400 WebP. Import order below matches the exact 01→24 order given.
import discover01 from '@/assets/discover/01.webp';
import discover02 from '@/assets/discover/02.webp';
import discover03 from '@/assets/discover/03.webp';
import discover04 from '@/assets/discover/04.webp';
import discover05 from '@/assets/discover/05.webp';
import discover06 from '@/assets/discover/06.webp';
import discover07 from '@/assets/discover/07.webp';
import discover08 from '@/assets/discover/08.webp';
import discover09 from '@/assets/discover/09.webp';
import discover10 from '@/assets/discover/10.webp';
import discover12 from '@/assets/discover/12.webp';
import discover14 from '@/assets/discover/14.webp';
import discover15 from '@/assets/discover/15.webp';
import discover16 from '@/assets/discover/16.webp';
import discover17 from '@/assets/discover/17.webp';
import discover18 from '@/assets/discover/18.webp';
import discover19 from '@/assets/discover/19.webp';
import discover20 from '@/assets/discover/20.webp';
import discover21 from '@/assets/discover/21.webp';
import discover23 from '@/assets/discover/23.webp';
import discover24 from '@/assets/discover/24.webp';
import discoverMontre from '@/assets/discover/montre-casio.webp';

export type CategoryId =
  | 'vetements'
  | 'chaussures'
  | 'sacs'
  | 'beaute'
  | 'parfums'
  | 'bijoux'
  | 'lingerie'
  | 'enfants'
  | 'tissus'
  | 'gift-box'
  | 'autres';

// Full fabric-type list for the Tissus category — a dedicated filter
// dimension (data/filters.ts), not a subcategory: a Tissus product has no
// subcategory, only a fabric_type (see the Phase 1 migration).
export const fabricTypes = [
  'Wax', 'Super Wax', 'Vlisco', 'Bazin', 'Bazin riche', 'Getzner', 'Coton',
  'Dentelle', 'Dentelle brodée', 'Dentelle guipure', 'Guipure', 'Djipure',
  'Soie', 'Satin', 'Mousseline', 'Crêpe', 'Lin', 'Tulle', 'Organza',
  'Voile', 'Voile suisse', 'Jersey', 'Velours', 'Brocart', 'Tissu brodé',
  'Brodé Pirkha', 'Brodé autriche', 'Brodé Lafaya', 'Perlage',
  'Super Cent', 'Super Cent fil-à-fil', 'Fil-à-fil', 'Jazz', 'Asli Rubia',
  'Denim / Jean', 'Polyester', 'Autre tissu',
] as const;
export type FabricType = typeof fabricTypes[number];

export const fabricSaleModes = ['metre', 'kilogramme', 'piece'] as const;
export type FabricSaleMode = typeof fabricSaleModes[number];
export const fabricSaleModeLabels: Record<FabricSaleMode, string> = {
  metre: 'Au mètre', kilogramme: 'Au kilogramme', piece: 'À la pièce',
};
export const fabricSaleModeUnit: Record<FabricSaleMode, string> = {
  metre: 'm', kilogramme: 'kg', piece: 'pièce',
};
// min/max/step the customer's quantity selector enforces client-side — the
// real authority is create_order() itself (see the Phase 1 migration),
// this only avoids letting the customer type an obviously invalid value.
export const fabricQuantityRules: Record<FabricSaleMode, { min: number; max: number; step: number }> = {
  metre: { min: 0.5, max: 10, step: 0.5 },
  kilogramme: { min: 0.5, max: 10, step: 0.5 },
  piece: { min: 1, max: 10, step: 1 },
};

export const fabricAvailabilityStatuses = ['unique', 'limite', 'disponible', 'gros_stock'] as const;
export type FabricAvailabilityStatus = typeof fabricAvailabilityStatuses[number];
export const fabricAvailabilityLabels: Record<FabricAvailabilityStatus, string> = {
  unique: 'Pièce unique', limite: 'Stock limité', disponible: 'En stock', gros_stock: 'Gros stock',
};

// "2,5" / "10" / "1" — one decimal only when the value actually has one,
// French comma — shared by every place a fabric quantity is displayed
// (product page, cart, checkout, order history) so they never drift.
export function formatFabricQuantity(qty: number): string {
  return qty % 1 === 0 ? String(qty) : qty.toFixed(1).replace('.', ',');
}

// Free-text quantity entry (the product page's quantity field) — accepts
// both "," and "." as the decimal separator. Returns null for anything
// that isn't a plain number (including an empty/partial string while the
// customer is still typing), never throws.
export function parseFabricQuantity(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (normalized === '' || !/^\d*\.?\d*$/.test(normalized) || normalized === '.') return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

// Mirrors create_order()'s own server-side bounds/step check (see the
// Phase 1 migration) — this is advisory only, to block an obviously
// invalid "Ajouter au panier" before it ever reaches the server, never the
// real authority on what's billed.
export function validateFabricQuantity(mode: FabricSaleMode, value: number): string | null {
  const { min, max, step } = fabricQuantityRules[mode];
  if (value < min || value > max) {
    return mode === 'piece'
      ? `Quantité invalide : entre ${min} et ${max} pièces.`
      : `Quantité invalide : entre ${formatFabricQuantity(min)} et ${max}, par paliers de ${formatFabricQuantity(step)}.`;
  }
  const steps = value / step;
  if (Math.abs(Math.round(steps) - steps) > 1e-9) {
    return mode === 'piece'
      ? 'Quantité invalide : uniquement des nombres entiers de pièces.'
      : `Quantité invalide : par paliers de ${formatFabricQuantity(step)}.`;
  }
  return null;
}

export interface SubCategory { id: string; label: string; }
export interface Category { id: CategoryId; label: string; subcategories: SubCategory[]; }

export const categories: Category[] = [
  { id: 'vetements', label: 'Vêtements', subcategories: [
    { id: 'femme', label: 'Femme' }, { id: 'homme', label: 'Homme' },
  ]},
  { id: 'chaussures', label: 'Chaussures', subcategories: [
    { id: 'femme', label: 'Femme' }, { id: 'homme', label: 'Homme' },
  ]},
  { id: 'sacs', label: 'Sacs & Maroquinerie', subcategories: [
    { id: 'sacs-a-main', label: 'Sacs à main' }, { id: 'sacs-bandouliere', label: 'Sacs bandoulière' },
    { id: 'pochette', label: 'Pochette' }, { id: 'portefeuilles', label: 'Portefeuilles' }, { id: 'sacs-a-dos', label: 'Sacs à dos' },
  ]},
  { id: 'beaute', label: 'Beauté', subcategories: [
    { id: 'maquillage', label: 'Maquillage' }, { id: 'skincare', label: 'Skincare' },
    { id: 'soins-capillaires', label: 'Soins capillaires' }, { id: 'hygiene', label: 'Hygiène & soins corporels' },
    { id: 'appareils-beaute', label: 'Appareils de beauté' },
    { id: 'mains-et-pieds', label: 'Manucure & Pédicure' },
  ]},
  { id: 'parfums', label: 'Parfums & Senteurs', subcategories: [
    // « Parfums » : tous les parfums, dont les mixtes (src/shared/subcategories.js).
    { id: 'parfums', label: 'Parfums' }, { id: 'parfums-femme', label: 'Parfums Femme' }, { id: 'parfums-homme', label: 'Parfums Homme' },
    { id: 'huiles-brumes', label: 'Huiles & Brumes' }, { id: 'encens-parfums-maison', label: 'Encens & Parfums de maison' },
  ]},
  { id: 'bijoux', label: 'Bijoux & Accessoires', subcategories: [
    { id: 'colliers', label: 'Colliers' }, { id: 'bracelets', label: 'Bracelets' }, { id: 'bagues', label: 'Bagues' },
    { id: 'boucles-oreilles', label: 'Boucles d\'oreilles' }, { id: 'montres', label: 'Montres' },
    { id: 'lunettes', label: 'Lunettes' }, { id: 'baya', label: 'Baya' },
    { id: 'ensemble-parure', label: 'Ensemble / Parure' },
    // Accessoires portés qui ne sont pas des bijoux (bonnet, voile, foulard…) :
    // le type précis est une caractéristique (« Type d'accessoire », filters.ts).
    { id: 'accessoires-mode', label: 'Accessoires de mode' },
  ]},
  { id: 'lingerie', label: 'Pyjamas & Lingerie', subcategories: [
    { id: 'pyjamas', label: 'Pyjamas & nuisettes' },
    { id: 'soutiens-gorge', label: 'Soutiens-gorge' }, { id: 'slips-culottes', label: 'Slips et culottes' },
    { id: 'lingerie', label: 'Lingerie & sous-vêtements' },
  ]},
  // Enfants (demande de la personne, 23 déc. 2026) : cosmétiques, habits filles, habits garçons, bébés ;
  // chaussures et accessoires ajoutés le 29 déc. 2026.
  { id: 'enfants', label: 'Enfants', subcategories: [
    { id: 'cosmetiques', label: 'Cosmétiques' }, { id: 'habits-filles', label: 'Habits filles' },
    { id: 'habits-garcons', label: 'Habits garçons' }, { id: 'bebes', label: 'Bébés' },
    { id: 'chaussures', label: 'Chaussures' }, { id: 'accessoires', label: 'Accessoires' },
  ]},
  // No subcategories — a Tissus product is differentiated by fabric_type
  // (see fabricTypes above), a dedicated filter, not a subcategory.
  { id: 'tissus', label: 'Tissus', subcategories: [] },
  // Gift Box : coffrets cadeaux composés par les boutiques (demande de la
  // personne, 15 déc. 2026). Pas de sous-catégorie ; l'occasion et le
  // destinataire sont des caractéristiques (filters.ts). Titre et
  // description de page : CATEGORY_HEADINGS / CATEGORY_TITLES (seoText.js).
  { id: 'gift-box', label: 'Coffrets cadeaux', subcategories: [] },
  // « Autres » : tout produit qui n'entre dans aucune catégorie ci-dessus.
  // Pas de sous-catégorie ; le vendeur nomme et décrit librement le produit.
  // Titre et description de page : CATEGORY_HEADINGS (src/shared/seoText.js).
  { id: 'autres', label: 'Autres', subcategories: [] },
];

/**
 * Sous-catégories regroupées le 21 nov. 2026 (« catégorie/ancienne » → nouvelle) :
 * une ancienne adresse ou un produit pas encore reclassé mène au bon endroit.
 */
export const RENAMED_SUBCATEGORIES: Record<string, string> = {
  'bijoux/bijoux-de-taille': 'baya',
  'lingerie/sous-vetements': 'lingerie',
  'lingerie/vetements-de-nuit': 'pyjamas',
};

export const categoryMap: Record<CategoryId, Category> = categories.reduce(
  (acc, c) => ({ ...acc, [c.id]: c }), {} as Record<CategoryId, Category>,
);

export const categoryTiles: { id: CategoryId; label: string; image: string }[] = [
  { id: 'vetements', label: 'Vêtements', image: 'https://images.pexels.com/photos/19816456/pexels-photo-19816456.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'beaute', label: 'Beauté', image: 'https://images.pexels.com/photos/8101511/pexels-photo-8101511.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'parfums', label: 'Parfums', image: 'https://images.pexels.com/photos/7364096/pexels-photo-7364096.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'chaussures', label: 'Chaussures', image: 'https://images.pexels.com/photos/31450733/pexels-photo-31450733.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'sacs', label: 'Sacs', image: 'https://images.pexels.com/photos/7953286/pexels-photo-7953286.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'bijoux', label: 'Bijoux', image: 'https://images.pexels.com/photos/8165653/pexels-photo-8165653.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'lingerie', label: 'Pyjamas & Lingerie', image: 'https://images.pexels.com/photos/6311392/pexels-photo-6311392.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
  { id: 'tissus', label: 'Tissus', image: 'https://images.pexels.com/photos/3965543/pexels-photo-3965543.jpeg?auto=compress&cs=tinysrgb&h=650&w=940' },
];

export interface HomeCircleTile {
  id: string;
  label: string;
  /** Empty: the photo of a real product of the tile's destination is used (see HomePage). */
  image: string;
  route: string;
  highlight?: boolean;
  /** Shown even while its destination has no product yet. */
  alwaysShow?: boolean;
}

// Curated shortcut circles shown on the homepage — a mix of Promos + the
// most relevant subcategories (not the full category list, and no exact
// semantic duplicates: a specific item is only kept alongside its general
// category when it adds a genuinely distinct shortcut, e.g. Bijoux +
// Colliers). Images are reused from the same flagship products they
// represent, for visual consistency. Items with no dedicated subcategory
// route through a search query on their own label instead of a fabricated
// category id.
//
// Deliberately capped at 27 (rows are balanced on tablet/desktop — see
// DiscoverMarquee) so each circle can render large and legible instead of
// shrinking to fit everything in; trimming this list is what keeps the
// circles big, not the other way around. Categories left out of this
// shortcut row (Chemises, Kimono, Sandales, Baskets, Gommage, Colliers,
// Nuisettes) are untouched everywhere else — full taxonomy, category pages
// and search all still have them.
export const homeCircleTiles: HomeCircleTile[] = [
  { id: 'promos', label: 'Promos', image: discover01, route: '/promos', highlight: true },
  { id: 'mode-femme', label: 'Femme', image: discover02, route: '/categorie/vetements/femme' },
  { id: 'mode-homme', label: 'Homme', image: discover03, route: '/categorie/vetements/homme' },
  { id: 'robes', label: 'Robes', image: discover04, route: '/recherche?q=robes' },
  { id: 'traditionnel-femme', label: 'Traditionnel Femme', image: discover05, route: '/recherche?q=traditionnel femme' },
  { id: 'traditionnel-homme', label: 'Traditionnel Homme', image: discover06, route: '/recherche?q=traditionnel homme' },
  { id: 'made-in-senegal', label: 'Made in Senegal', image: discover07, route: '/recherche?q=made in senegal' },
  { id: 'chaussures', label: 'Chaussures', image: discover08, route: '/categorie/chaussures/femme' },
  { id: 'sacs-a-main', label: 'Sacs', image: discover09, route: '/categorie/sacs/sacs-a-main' },
  { id: 'maquillage', label: 'Maquillage', image: discover10, route: '/categorie/beaute/maquillage' },
  // Enfants (23 déc. 2026) : remplace « Faux cils ». Pas de photo imposée : la tuile utilise la photo d'un vrai produit de la catégorie
  // et n'apparaît que s'il y en a un.
  { id: 'enfants', label: 'Enfants', image: '', route: '/categorie/enfants' },
  { id: 'skincare', label: 'Skincare', image: discover12, route: '/categorie/beaute/skincare' },
  // Placeholder visual (stock photo, not one of the user-provided WebP
  // crops the other 23 circles use) — swapped in on explicit "mets ce que
  // tu peux, on corrigera" instruction; replace with a real provided photo
  // cropped/optimized the same way as discover01-24 when available.
  { id: 'tissus', label: 'Tissus', image: 'https://images.pexels.com/photos/3965543/pexels-photo-3965543.jpeg?auto=compress&cs=tinysrgb&h=650&w=940', route: '/categorie/tissus', alwaysShow: true },
  // Streetwear/Voile/Abaya n'ont pas encore de sous-catégorie dédiée dans la
  // taxonomie (comme Robes plus haut) : ils routent vers une recherche
  // sur leur propre libellé, qui remontera les produits dès qu'un vendeur
  // les tague avec ce type/style.
  { id: 'streetwear', label: 'Streetwear', image: discover14, route: '/recherche?q=streetwear' },
  { id: 'voile', label: 'Voile', image: discover15, route: '/recherche?q=voile' },
  { id: 'abaya', label: 'Abaya', image: discover16, route: '/recherche?q=abaya' },
  { id: 'soins-capillaires', label: 'Soins capillaires', image: discover17, route: '/categorie/beaute/soins-capillaires' },
  { id: 'parfums', label: 'Parfums', image: '', route: '/categorie/parfums/parfums' },
  { id: 'parfums-femme', label: 'Parfums Femme', image: discover18, route: '/categorie/parfums/parfums-femme' },
  { id: 'parfums-homme', label: 'Parfums Homme', image: discover19, route: '/categorie/parfums/parfums-homme' },
  { id: 'encens', label: 'Encens', image: discover20, route: '/categorie/parfums/encens-parfums-maison' },
  { id: 'huiles-brumes', label: 'Huiles & brumes', image: '', route: '/categorie/parfums/huiles-brumes' },
  { id: 'mains-et-pieds', label: 'Manucure & pédicure', image: '', route: '/categorie/beaute/mains-et-pieds' },
  { id: 'boucles-oreilles', label: 'Boucles d\'oreilles', image: '', route: '/categorie/bijoux/boucles-oreilles' },
  { id: 'bijoux', label: 'Bijoux', image: discover21, route: '/categorie/bijoux' },
  // Montres : photo fournie par la propriétaire (24 nov. 2026), montre Casio, recadrée en
  // 400×400 WebP et embarquée localement comme les autres vignettes « À découvrir ».
  { id: 'montres', label: 'Montres', image: discoverMontre, route: '/categorie/bijoux/montres' },
  { id: 'pyjamas', label: 'Pyjamas', image: discover23, route: '/categorie/lingerie/pyjamas' },
  { id: 'sous-vetements', label: 'Lingerie', image: discover24, route: '/categorie/lingerie/lingerie' },
];

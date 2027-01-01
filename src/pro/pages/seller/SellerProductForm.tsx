import { useState, useMemo, useEffect, useRef } from 'react';
import { isRealGoldJewelry, GOLD_JEWELRY_MESSAGE, GOLD_JEWELRY_HINT } from '@/lib/goldJewelry';
import { allowsCustomColorCombos, addCustomColor, customColorTexts, findSameName, normalizeCustomColor, normalizeVolume, sortVolumes, type MeasureUnit, CUSTOM_COLOR_MAX_LENGTH } from '@/lib/variantValues';
import { tierDraftError, tiersFromDrafts, type TierDraft } from '@/lib/quantityPriceCore';
import QuantityPriceEditor from '@/pro/components/QuantityPriceEditor';
import ProductServiceEditor from '@/pro/components/ProductServiceEditor';
import { SUPPLIER_NAME_MAX_LENGTH } from '@/lib/supplierName';
import { parseUnitCost, grossMargin, formatFcfa, formatMargin } from '@/lib/supplierCore';
import {
  fetchSupplierChoices, createSupplierStub, fetchProductSupplierCosts, saveProductSupplierData, variantKey,
  type SupplierChoice,
} from '@/lib/supabaseProductSuppliers';
import { isWaistMeasureSupported } from '@/lib/waistSupport';
import { usePro } from '../../ProContext';
import {
  categories, categoryMap, type CategoryId,
  fabricTypes, fabricSaleModes, fabricSaleModeLabels, fabricSaleModeUnit,
  fabricAvailabilityStatuses, fabricAvailabilityLabels,
  type FabricSaleMode, type FabricAvailabilityStatus,
} from '@/data/categories';
import { getFilters, WATCH_GROUP_IDS, GLASSES_GROUP_IDS, FASHION_ACCESSORY_GROUP_ID, type FilterGroup } from '@/data/filters';
import { OTHER_OPTION, OTHER_DETAIL_MAX_LENGTH, splitOtherValues, joinOtherValues, toggleSkinType } from '@/lib/otherOption';
import { MAKEUP_SHADES_BY_TYPE } from '@/data/makeupShades';
import { discountPercent, COLOR_PRINT_VARIANT_KEY } from '@/data/products';
import { getColor } from '@/data/colors';
import VendorNoticeBanner, { type VendorNotice } from '../../components/VendorNoticeBanner';
import { fetchModerationFlags, latestUnresolvedFlag } from '@/lib/supabaseModeration';
import {
  createProductInSupabase,
  updateProductInSupabase,
  fetchProductForEdit,
  deleteProductImage,
  addProductMedia,
  reorderProductMedia,
  saveProductPhotoColors,
  MAX_PRODUCT_MEDIA_ITEMS,
  MAX_PRODUCT_VIDEOS,
  ACCEPTED_VIDEO_MIME_TYPES,
  ACCEPTED_VIDEO_EXTENSIONS,
  resolveVideoContentType,
  withContentType,
  type SupabaseProductStatus,
  type NewProductMedia,
} from '@/lib/supabaseSellerProducts';
import { resolveImageUrl } from '@/lib/supabaseCatalog';
import {
  DRAFT_AUTOSAVE_DELAY_MS, hasMeaningfulDraftContent, canAutosaveProduct, draftSignature, shouldAutosave,
  draftStatusLabel, readRememberedDraftId, rememberDraftId, forgetDraftId, safeLocalStorage,
  applyAttachedMedia, isUploadStillWanted, blockingProductErrors, type DraftSaveState,
} from '@/lib/productDraftCore';
import PatternSwatch, { PatternSwatchPreview } from '@/components/PatternSwatch';
import { SIZE_SYSTEMS, OTHER_SIZE_SYSTEM_IDS, sizeSystemOf, sortSizes, normalizeCustomSize, CUSTOM_SIZE_MAX_LENGTH } from '@/shared/clothingSizes';
import { MAX_VIDEO_SECONDS, MAX_VIDEO_SOURCE_MB, sizeSummary, formatMo } from '@/lib/videoOptimizeCore';
import type { VideoOptimizeError } from '@/lib/videoOptimize';
import ImageCropModal from '../../components/ImageCropModal';
import LogoOverlayModal, { type OverlayResult } from '../../components/LogoOverlayModal';
import { X, Package, ChevronDown, Check, Camera, Star, Video, ArrowUp, ArrowDown, Sparkles, Crop, RefreshCw, Plus } from 'lucide-react';
import { isProductLimitError, PRODUCT_LIMIT_DRAFT_MESSAGE } from '@/lib/productLimitCore';
import ColorPhotoLinker from '@/pro/components/ColorPhotoLinker';
import { photoColor, togglePhotoColor } from '@/lib/colorPhotoCore';

// products.status in Supabase only accepts draft/active/flagged/disabled —
// there is no 'published' value there. The form's own draft/published
// choice (used everywhere else in the local mock product model) is mapped
// to the Supabase-accepted value only at the point of writing to Supabase.
const SUPABASE_STATUS_FOR_FORM_STATUS: Record<'draft' | 'published', SupabaseProductStatus> = {
  draft: 'draft',
  published: 'active',
};

// Chrome (and other browsers) change a focused number input's value on
// mouse-wheel scroll — so simply scrolling this long form with the cursor
// resting over a stock or price field silently increments/decrements it
// (a seller meaning to enter "5" for stock can end up seeing "15" without
// ever touching the field). Blurring on wheel hands the scroll back to the
// page instead of the input, exactly like every other number field the
// seller doesn't expect to change from a scroll gesture.
const blurOnWheel = (e: React.WheelEvent<HTMLInputElement>) => e.currentTarget.blur();

// Which filter groups are single-choice (radio-like) vs descriptive multi-choice
// (checkbox-like, but never split stock) vs true variant dimensions (checkbox-like
// AND generate one stock/price line per selected value).
// « peau » (Type de peau) est à choix multiple depuis le 24 nov. 2026, avec
// « Tous types de peau » exclusif (toggleSkinType) : un produit enregistré
// avec une seule valeur se relit tel quel.
const SINGLE_CHOICE_IDS = new Set(['type', 'style', 'texture', 'matiere', 'typeproduit', 'longueurongles', 'typedecils', 'longueurdescils', 'matieredescils', FASHION_ACCESSORY_GROUP_ID, ...WATCH_GROUP_IDS, ...GLASSES_GROUP_IDS]);
// The one exception to 'type' being single-choice: for Vêtements (Femme and
// Homme), several clothing types can describe the same product (e.g. "Robes"
// and "Grande taille", or "T-shirts" and "Tenues de sport") — a product must
// be able to carry a cross-cutting discovery tag (Grande taille, Mode
// modeste, Tenues de sport) without losing its own logical type. Still purely
// descriptive — 'type' was never a variant dimension, so this never
// generates stock/price combinations.
const isVetementsTypeGroup = (categoryId: string, subId: string, groupId: string): boolean =>
  categoryId === 'vetements' && (subId === 'femme' || subId === 'homme') && groupId === 'type';
// Only these represent a genuinely different version of the product being sold —
// the ones allowed to generate stock/price combinations. Descriptive multi-choice
// attributes like "besoin" or "famille" (notes olfactives) are intentionally left
// out: several can apply at once, but they only describe the product and must
// never split it into separate stock lines. "motif" (Léopard, Floral...) is
// included here too — a printed variant is as real a stock line as a color.
const VARIANT_DIMENSION_IDS = new Set(['taille', 'couleur', 'motif', 'longueur', 'densite', 'volume', 'senteur']);
const COLOR_GROUP_IDS = new Set(['couleur']);

// Colours and prints: as soon as BOTH have selected values they form ONE
// stock dimension — a print is a variant of its own, exactly like a colour
// (Noir, Rouge, Léopard × S, M = 6 stock lines, never Noir × Léopard). Its
// values are the selected colours followed by the selected prints, saved
// under COLOR_PRINT_VARIANT_KEY ("Couleur / Imprimé"). With only colours or
// only prints selected nothing changes: one dimension keyed by the group's
// own label ("Couleur" / "Motif / Imprimé"), exactly as before.
const COLOR_PRINT_DIMENSION_ID = 'couleur+motif';

// One stock dimension = one key of product_variants.attributes. Most are a
// single option group; the combined colour/print one merges two.
interface StockDimension {
  id: string;
  label: string;
  values: string[];
  isColor: boolean;
}

// `crossColorPrint` is only ever true for a product saved before this rule,
// whose variants still cross every colour with every print (rows carrying
// both "Couleur" and "Motif / Imprimé"): kept as-is so its existing stock
// lines load and save unchanged, until the seller explicitly separates them.
function buildStockDimensions(groups: FilterGroup[], valuesFor: (groupId: string) => string[], crossColorPrint: boolean): StockDimension[] {
  const active = groups
    .filter((g) => VARIANT_DIMENSION_IDS.has(g.id))
    .map((g) => ({ group: g, values: valuesFor(g.id) }))
    .filter((s) => s.values.length > 0);
  const colors = active.find((s) => s.group.id === 'couleur');
  const prints = active.find((s) => s.group.id === 'motif');
  const merge = Boolean(colors && prints) && !crossColorPrint;

  const dimensions: StockDimension[] = [];
  for (const s of active) {
    if (merge && (s === colors || s === prints)) {
      if (dimensions.some((d) => d.id === COLOR_PRINT_DIMENSION_ID)) continue;
      // Deduplicated: a name offered by both lists (e.g. "Multicolore" for
      // bijoux) is still one single stock line.
      const values = [...new Set([...(colors?.values ?? []), ...(prints?.values ?? [])])];
      dimensions.push({ id: COLOR_PRINT_DIMENSION_ID, label: COLOR_PRINT_VARIANT_KEY, values, isColor: true });
      continue;
    }
    dimensions.push({ id: s.group.id, label: s.group.label, values: s.values, isColor: COLOR_GROUP_IDS.has(s.group.id) });
  }
  return dimensions;
}

// Every combination of one value per dimension, in dimension order — the
// same order its parts are joined in for a `comboData` key ("S|Noir").
function cartesianProduct(dimensions: StockDimension[]): string[][] {
  if (dimensions.length === 0) return [];
  return dimensions.reduce<string[][]>((acc, d) => acc.flatMap((combo) => d.values.map((v) => [...combo, v])), [[]]);
}

// A saved variant's value for one stock dimension. The colour/print
// fallback covers a product saved under the combined key whose selections
// no longer form the combined dimension — its stock is carried over to the
// plain "Couleur" / "Motif / Imprimé" line instead of being dropped.
function variantValueFor(attributes: Record<string, string>, dimension: StockDimension): string | undefined {
  const value = attributes[dimension.label];
  if (value) return value;
  if (dimension.id === 'couleur' || dimension.id === 'motif') return attributes[COLOR_PRINT_VARIANT_KEY] || undefined;
  return undefined;
}

// Contenances de la plus petite à la plus grande ; les autres choix restent tels quels.
function resolveEffectiveValues(selections: OptionSelection, groupId: string): string[] {
  const raw = selections[groupId] ?? [];
  return groupId === 'volume' ? sortVolumes(raw) : raw;
}

// iOS/iPadOS Safari never fetches a video's first frame on its own: the
// preview stays an empty box ("la vidéo ne charge pas"). preload="metadata"
// plus a media-fragment start time (#t=0.1) makes it decode and show that
// frame — works for blob: previews and Storage URLs alike.
function withFirstFrame(url: string): string {
  return url.includes('#') ? url : `${url}#t=0.1`;
}

// `accept` for the video picker: video/* keeps the iPad/iPhone photo library
// offered; the extensions cover pickers that don't know a file's MIME type.
const VIDEO_INPUT_ACCEPT = ['video/*', ...ACCEPTED_VIDEO_MIME_TYPES, ...ACCEPTED_VIDEO_EXTENSIONS.map((e) => `.${e}`)].join(',');

// Number of colors to show before "Voir plus"
const COLOR_PREVIEW_COUNT = 8;

// Contenances proposées ; la vendeuse écrit les autres, autant qu'elle veut.
const VOLUME_BASE_OPTIONS = ['30 ml', '50 ml', '100 ml'];
// Encens "Type" — descriptive only (choix multiple, jamais une variante de
// stock — the group id is new and isn't in VARIANT_DIMENSION_IDS).
const ENCENS_TYPE_OPTIONS = ['Gowé', 'Sarkhtan', 'Nakk', 'Bant'];
// Encens & Parfums de maison "Notes" (Diffuseur, Bougie, Huile à brûler,
// Parfum d'ambiance — never Encens) — also descriptive/multi-choice only,
// same reasoning as ENCENS_TYPE_OPTIONS above.
const ENCENS_MAISON_NOTES_OPTIONS = ['Orientale', 'Fruitée', 'Florale', 'Boisée'];

// Maquillage > Faux cils uniquement (inspiré des fiches Shein) : caractéristiques
// descriptives, jamais des variantes de stock (aucun de ces identifiants n'est dans
// VARIANT_DIMENSION_IDS ; « longueurdescils » ≠ « longueur », qui est une variante).
const LASH_TYPE_OPTIONS = ['Bande complète', 'Demi-cils', 'Cils individuels / extensions'];
const LASH_EFFECT_OPTIONS = ['Naturel', 'Volume', 'Volume russe', 'Œil de chat', 'Fox eye (œil de renard)', 'Wispy / effilé', 'Dramatique'];
const LASH_LENGTH_OPTIONS = ['Court (8 à 12 mm)', 'Moyen (13 à 16 mm)', 'Long (17 à 20 mm)', 'Très long (21 mm et plus)'];
const LASH_MATERIAL_OPTIONS = ['Fibres synthétiques', 'Effet vison', 'Soie'];

// Manucure & Pédicure > Faux ongles only — Longueur/Forme/Type de style are
// purely descriptive (none of these ids are in VARIANT_DIMENSION_IDS), and
// never shown for Soins, Henné or Vernis.
const NAIL_LENGTH_OPTIONS = ['Court', 'Moyen', 'Long'];
const NAIL_SHAPE_OPTIONS = ['Carré', 'Amande', 'Coffin', 'Stiletto', 'Ovale', 'Rond'];
const NAIL_STYLE_OPTIONS = ['French', 'Uni', 'Nude', 'Marbré', 'Floral', 'Fleurs', '3D', 'Strass', 'Pailleté', 'Paillettes', 'Chromé', 'Léopard', 'Écaille', 'Cat Eye', 'Cœur', 'Papillon', 'Abstrait', 'Autre'];
// Faux ongles color palette — uses the shared 'couleur' group id (already a
// real stock-splitting variant dimension + color-swatch id everywhere else
// in this form, e.g. clothing) so a nail-polish color is one more product
// variant like any other, not a second color system.
const NAIL_COLOR_OPTIONS = ['Noir', 'Blanc', 'Rouge', 'Rose', 'Nude', 'Beige', 'Marron', 'Bordeaux', 'Bleu', 'Vert', 'Violet', 'Doré', 'Argenté', 'Multicolore'];

// Human labels for validate()'s error keys, used to build a clear summary
// of exactly which field is blocking "Publier".
const VALIDATION_FIELD_LABELS: Record<string, string> = {
  category: 'Catégorie',
  name: 'Nom du produit',
  description: 'Description',
  price: 'Prix',
  images: 'Photos',
  fabricType: 'Type de tissu',
  saleMode: 'Mode de vente',
  availabilityStatus: 'Disponibilité',
  supplier: 'Fournisseur',
  supplierCost: 'Prix fournisseur',
  promoPrice: 'Prix promo',
  promoEnd: 'Fin de la promo',
  quantityPrices: 'Prix par quantité',
  urgentOk: 'Livraison en 4 heures',
};

// Maquillage : les teintes dépendent du type de produit (fond de teint, rouge à
// lèvres, crayon à sourcils…) — voir src/data/makeupShades.ts.
const makeupColorsByType = MAKEUP_SHADES_BY_TYPE;

// Short placeholder examples for "Nom du produit" / "Description", to help the
// seller without pre-filling the fields. Keyed by category/subcategory, with a
// category-level and a generic fallback.
const examplesBySubcategory: Record<string, { name: string; description: string }> = {
  'vetements/femme': { name: 'Ex. Robe longue satinée', description: 'Ex. Robe fluide, coupe élégante, idéale pour les sorties et événements.' },
  'vetements/homme': { name: 'Ex. Chemise slim en lin', description: 'Ex. Chemise légère, coupe ajustée, idéale pour les journées chaudes.' },
  'chaussures/femme': { name: 'Ex. Escarpins talon 8 cm', description: 'Ex. Escarpins élégants et confortables, pour le bureau ou la soirée.' },
  'chaussures/homme': { name: 'Ex. Mocassins en cuir', description: 'Ex. Mocassins souples en cuir véritable, semelle confortable.' },
  'sacs/sacs-a-main': { name: 'Ex. Sac à main structuré', description: 'Ex. Sac en cuir, format moyen, compartiment intérieur zippé.' },
  'beaute/maquillage': { name: 'Ex. Rouge à lèvres mat', description: 'Ex. Rouge à lèvres longue tenue, fini mat, confortable à porter.' },
  'beaute/skincare': { name: 'Ex. Sérum hydratant visage', description: 'Ex. Sérum léger pour peau sèche à mixte, hydratation quotidienne.' },
  'beaute/soins-capillaires': { name: 'Ex. Shampoing hydratant', description: 'Ex. Shampoing doux, nettoie en douceur et hydrate les cheveux secs.' },
  'beaute/appareils-beaute': { name: 'Ex. Sèche-cheveux ionique 2200 W', description: 'Ex. Sèche-cheveux puissant, 3 vitesses, embout concentrateur et diffuseur inclus.' },
  'beaute/hygiene': { name: 'Ex. Gel douche karité', description: 'Ex. Gel douche hydratant au beurre de karité, parfum doux.' },
  'parfums/parfums': { name: 'Ex. Eau de parfum mixte ambrée', description: 'Ex. Parfum mixte aux notes ambrées et boisées.' },
  'parfums/parfums-femme': { name: 'Ex. Eau de parfum vanille ambrée', description: 'Ex. Parfum femme aux notes vanillées, ambrées et florales.' },
  'parfums/parfums-homme': { name: 'Ex. Eau de parfum boisée épicée', description: 'Ex. Parfum homme aux notes boisées, épicées et ambrées.' },
  'parfums/huiles-brumes': { name: 'Ex. Brume parfumée fleur de tiaré', description: 'Ex. Brume légère et fraîche, à vaporiser sur la peau ou les cheveux.' },
  'parfums/encens-parfums-maison': { name: 'Ex. Encens oud premium', description: 'Ex. Encens naturel au oud, parfum boisé et enveloppant.' },
  'bijoux/colliers': { name: 'Ex. Collier fin plaqué or', description: 'Ex. Collier fin et délicat, plaqué or, pour un port quotidien.' },
  'bijoux/accessoires-mode': { name: 'Ex. Foulard en soie imprimé', description: 'Ex. Foulard léger et doux, à porter en turban, en voile ou autour du cou.' },
  'lingerie/soutiens-gorge': { name: 'Ex. Soutien-gorge push-up en dentelle', description: 'Ex. Soutien-gorge à bonnets lisses, finition dentelle florale, bretelles réglables.' },
  'enfants/cosmetiques': { name: 'Ex. Crème hydratante douce pour enfants', description: 'Ex. Crème sans parfum fort, adaptée à la peau sensible des enfants, à partir de quel âge.' },
  'enfants/habits-filles': { name: 'Ex. Robe fille 4-6 ans en coton', description: 'Ex. Robe légère en coton, tailles par âge, idéale pour les fêtes.' },
  'enfants/habits-garcons': { name: 'Ex. Polo garçon manches longues 2-8 ans', description: 'Ex. Polo en coton doux, tailles par âge, coupe confortable.' },
  'enfants/bebes': { name: 'Ex. Body bébé coton 3-6 mois', description: 'Ex. Body doux en coton, ouverture à pressions, de la naissance à 24 mois.' },
  'enfants/chaussures': { name: 'Ex. Ballerines fille à nœud', description: 'Ex. Ballerines souples et confortables, pointures 24 à 32, pour les fêtes ou tous les jours.' },
  'enfants/accessoires': { name: 'Ex. Cartable enfant imprimé', description: 'Ex. Cartable léger, bretelles réglables, compartiment principal zippé, à partir de quel âge.' },
  'lingerie/slips-culottes': { name: 'Ex. Culotte en coton sans couture', description: 'Ex. Culotte confortable en coton doux, coupe invisible sous les vêtements.' },
  'lingerie/lingerie': { name: 'Ex. Culotte coton sans couture', description: 'Ex. Culotte confortable en coton doux, coupe invisible sous les vêtements.' },
};

const examplesByCategory: Record<string, { name: string; description: string }> = {
  vetements: { name: 'Ex. Robe longue satinée', description: 'Ex. Robe fluide, coupe élégante, idéale pour les sorties et événements.' },
  chaussures: { name: 'Ex. Escarpins talon 8 cm', description: 'Ex. Escarpins élégants et confortables.' },
  sacs: { name: 'Ex. Sac à main structuré', description: 'Ex. Sac en cuir véritable, format moyen.' },
  beaute: { name: 'Ex. Sérum hydratant visage', description: 'Ex. Sérum léger pour peau sèche à mixte, hydratation quotidienne.' },
  parfums: { name: 'Ex. Eau de parfum vanille ambrée', description: 'Ex. Parfum femme aux notes vanillées, ambrées et florales.' },
  bijoux: { name: 'Ex. Collier fin plaqué or', description: 'Ex. Collier délicat pour un port quotidien.' },
  lingerie: { name: 'Ex. Pyjama deux pièces en coton', description: 'Ex. Pyjama doux et confortable, idéal pour les soirées fraîches.' },
  enfants: { name: 'Ex. Robe fille 4-6 ans', description: 'Ex. Ce que c\'est, la matière, pour quel âge.' },
  'gift-box': { name: 'Ex. Coffret cadeau parfum et bougie', description: 'Ex. Ce que contient le coffret, pour qui, et l\'occasion.' },
  autres: { name: 'Ex. Nom précis du produit', description: 'Ex. Ce que c\'est, sa matière, ses dimensions et son usage.' },
};

interface OptionSelection {
  // groupId -> selected values (string[] for multiple, string[0] for single)
  [groupId: string]: string[];
}

// Pure, standalone version of the option-groups derivation — used by both
// the live form (its useMemo just calls this) and the edit-mode loader,
// which needs the exact same category-specific group list to reconstruct
// `selections`/`comboData` from a loaded product's descriptive_attributes
// and variants. Keeping one implementation avoids the two ever drifting
// apart.
function computeOptionGroups(categoryId: string, subId: string, selectedTypeProduit: string | undefined, isMakeup: boolean): FilterGroup[] {
  if (!categoryId) return [];
  // Catégorie à sous-catégories : rien tant que la sous-catégorie n'est pas choisie
  // (sinon on mélangerait, par exemple, des types de maquillage et de skincare).
  if (!subId && (categories.find((c) => c.id === categoryId)?.subcategories.length ?? 0) > 0) return [];
  let groups = getFilters(categoryId, subId || undefined).filter((g) => g.id !== 'prix');

  // Tissus: fabric_type and sale_mode are their own dedicated, required
  // fields with their own state (rendered in their own "Tissu" card, saved
  // to their own products columns) — never generic multi-choice chips under
  // "Type et caractéristiques" like every other filter group. couleur/motif
  // stay in the generic groups below unchanged: they're real variant
  // dimensions here too, same mechanism as every other category.
  if (categoryId === 'tissus') groups = groups.filter((g) => g.id !== 'typetissu' && g.id !== 'modevente');

  if (isMakeup) {
    groups = groups.filter((g) => g.id !== 'couleur');
    const shades = selectedTypeProduit ? makeupColorsByType[selectedTypeProduit] : undefined;
    if (shades && shades.length > 0) {
      groups = [...groups, { id: 'couleur', label: 'Couleur / Teinte', options: shades, collapsible: true }];
    }
  }

  const isEncensMaison = categoryId === 'parfums' && subId === 'encens-parfums-maison';
  const showsEncensType = isEncensMaison && selectedTypeProduit === 'Encens';
  // Encens au poids (g), huiles et parfums d'ambiance en ml : la vendeuse choisit l'unité.
  const showsEncensVolume = isEncensMaison && Boolean(selectedTypeProduit);
  const showsEncensNotesChips = isEncensMaison && Boolean(selectedTypeProduit) && selectedTypeProduit !== 'Encens';
  const showsVolume =
    (categoryId === 'beaute' && (subId === 'skincare' || subId === 'hygiene' || subId === 'soins-capillaires')) ||
    (categoryId === 'enfants' && subId === 'cosmetiques') ||
    (categoryId === 'parfums' && (subId === 'parfums' || subId === 'parfums-femme' || subId === 'parfums-homme' || subId === 'huiles-brumes')) ||
    showsEncensVolume;
  const showsLashFields = isMakeup && selectedTypeProduit === 'Faux cils';
  const isManucurePedicure = categoryId === 'beaute' && subId === 'mains-et-pieds';
  const showsNailFields = isManucurePedicure && selectedTypeProduit === 'Faux ongles';

  if (showsVolume) groups = [...groups, { id: 'volume', label: 'Volume', options: VOLUME_BASE_OPTIONS }];
  // Senteurs ou modèles : écrits par la vendeuse, chacun avec son stock.
  if (categoryId === 'parfums') groups = [...groups, { id: 'senteur', label: 'Senteur', options: [] }];
  if (showsEncensType) groups = [...groups, { id: 'typeencens', label: 'Type', options: ENCENS_TYPE_OPTIONS }];
  if (showsEncensNotesChips) groups = [...groups, { id: 'notesambiance', label: 'Notes', options: ENCENS_MAISON_NOTES_OPTIONS }];
  if (showsLashFields) {
    groups = [
      ...groups,
      { id: 'typedecils', label: 'Type de cils', options: LASH_TYPE_OPTIONS },
      { id: 'effet', label: 'Effet', options: LASH_EFFECT_OPTIONS },
      { id: 'longueurdescils', label: 'Longueur des cils', options: LASH_LENGTH_OPTIONS },
      { id: 'matieredescils', label: 'Matière', options: LASH_MATERIAL_OPTIONS },
    ];
  }
  if (showsNailFields) {
    groups = [
      ...groups,
      { id: 'couleur', label: 'Couleur', options: NAIL_COLOR_OPTIONS, collapsible: true },
      { id: 'longueurongles', label: 'Longueur', options: NAIL_LENGTH_OPTIONS },
      { id: 'formeongles', label: 'Forme', options: NAIL_SHAPE_OPTIONS },
      // Label kept unchanged ("Type / style", not renamed to "Motif") so a
      // product saved before this change still finds its own data back —
      // descriptive_attributes is keyed by this exact label, both when
      // writing (buildDescriptiveAttributes) and reading back on edit.
      { id: 'styleongles', label: 'Type / style', options: NAIL_STYLE_OPTIONS },
    ];
  }

  return groups;
}

// A generated combination for the stock matrix
interface Combo {
  key: string; // unique key like "36|Noir"
  label: string; // display label like "36 / Noir"
  parts: string[]; // ["36", "Noir"]
  stock: number;
  price: number; // only used when priceByOption is ON
}

// Shared visual for every selectable chip in this form (category,
// subcategory, and every option group except color swatches, which keep
// their own presentation). The check icon's slot is always reserved and
// only toggles opacity, so a chip's width/height never change when it
// becomes selected — no wrapped-under-text checkmark, no layout shift.
function SelectableChip({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium leading-none transition-colors ${
        selected
          ? 'bg-burgundy text-white border border-burgundy'
          : 'bg-white border border-line text-ink/70 hover:border-ink/25 hover:text-ink'
      }`}
    >
      <span>{label}</span>
      <Check size={13} className={`shrink-0 transition-opacity ${selected ? 'opacity-100' : 'opacity-0'}`} aria-hidden={!selected} />
    </button>
  );
}

// One photo or video in the form's media gallery. `existing` is present
// only for media already persisted as a Supabase product_images row
// (needed to delete the right Storage objects + row if removed or
// re-branded); `file` is present only for a newly-selected/edited,
// not-yet-uploaded item. `originalFile`/`logoFile`/`brandingOverlay` are
// set only when a vendor logo overlay was applied — `file` is then the
// composited result, `originalFile` the untouched source a re-branding
// starts from again (never stacking overlays).
interface MediaItem {
  key: string;
  kind: 'image' | 'video';
  previewUrl: string;
  /** Couleur montrée par la photo (« Quelle photo pour chaque couleur ? »). */
  color?: string | null;
  file?: File;
  originalFile?: File;
  logoFile?: File;
  /** Vidéo : couverture extraite à l'import (envoyée comme miniature de la ligne). */
  coverFile?: File;
  coverUrl?: string;
  brandingOverlay?: { x: number; y: number; width: number; opacity: number };
  existing?: {
    id: string;
    storagePath: string;
    originalStoragePath: string | null;
    brandingOverlayLogoPath: string | null;
    thumbnailStoragePath: string | null;
    /** Couleur déjà enregistrée en base. */
    color?: string | null;
  };
}

// The crop modal's output: WebP, or JPEG on iPad/iPhone (no WebP encoder in
// Safari). Named after its REAL type, so the stored file's extension and
// Content-Type always match its bytes.
function croppedPhotoFile(blob: Blob): File {
  const type = blob.type || 'image/jpeg';
  const ext = type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg';
  return new File([blob], `photo-${Date.now()}.${ext}`, { type });
}

// « Nouveau produit » depuis un brouillon repris : le formulaire repart de zéro
// (nouvelle instance), le brouillon reste dans « Mes produits ».
export default function SellerProductForm({ productId }: { productId?: string }) {
  const [instance, setInstance] = useState(0);
  return <SellerProductFormInner key={`${productId ?? 'nouveau'}-${instance}`} productId={productId} onRestart={() => setInstance((n) => n + 1)} />;
}

function SellerProductFormInner({ productId, onRestart }: { productId?: string; onRestart: () => void }) {
  const { navigate, name: sellerShopName, sellerSupabaseShopId, sellerShopIsOfficial } = usePro();
  const isEditing = Boolean(productId);

  // Real moderation flag on this product (public.moderation_flags), never
  // the mock moderationHistory.
  const [latestModeration, setLatestModeration] = useState<VendorNotice | null>(null);
  useEffect(() => {
    if (!productId) return;
    let cancelled = false;
    fetchModerationFlags('product', productId).then((flags) => {
      if (cancelled) return;
      const active = latestUnresolvedFlag(flags);
      setLatestModeration(active ? { action: 'flagged', vendorMessage: active.note } : null);
    });
    return () => { cancelled = true; };
  }, [productId]);

  // The real product being edited — loaded straight from Supabase by id
  // below (never from ProContext's in-memory mock sellerProducts list,
  // which only ever reflects this browser session and is empty again after
  // a reload: that's what made "Modifier" behave like "Ajouter" before).
  const [existingProductId, setExistingProductId] = useState<string | null>(null);
  const [existingReference, setExistingReference] = useState('');
  const [existingStatus, setExistingStatus] = useState<SupabaseProductStatus | null>(null);
  // « Ajouter un produit » reprend le brouillon automatique mémorisé pour cette
  // boutique (src/lib/productDraftCore.ts) au lieu d'en créer un second.
  const [resumeDraftId, setResumeDraftId] = useState<string | null>(() => (productId ? null : readRememberedDraftId(safeLocalStorage(), sellerSupabaseShopId)));
  const loadProductId = productId ?? resumeDraftId;
  const [loadingExisting, setLoadingExisting] = useState(Boolean(loadProductId));
  const [loadError, setLoadError] = useState('');

  const [categoryId, setCategoryId] = useState<string>('');
  const [subId, setSubId] = useState<string>('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [images, setImages] = useState<MediaItem[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [imageActionError, setImageActionError] = useState('');
  // Optimisation de la vidéo choisie (dans le navigateur, avant l'envoi) :
  // le formulaire reste utilisable pendant ce temps.
  const [videoJob, setVideoJob] = useState<{ progress: number } | null>(null);
  const [videoNotice, setVideoNotice] = useState('');
  const [longVideo, setLongVideo] = useState<{ file: File; durationSec: number } | null>(null);
  const videoAbort = useRef<AbortController | null>(null);
  useEffect(() => () => videoAbort.current?.abort(), []);
  const [submitError, setSubmitError] = useState('');
  // Quota de produits publiés atteint : on propose d'enregistrer en brouillon (toujours accepté).
  const [limitDraftOffer, setLimitDraftOffer] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // Photos awaiting the crop/reposition step, processed one at a time.
  const [pendingCropFiles, setPendingCropFiles] = useState<File[]>([]);
  // Media currently open in the logo-branding modal, and the plain
  // (un-composited) file it should be applied to.
  const [brandingTargetKey, setBrandingTargetKey] = useState<string | null>(null);
  const [brandingBaseFile, setBrandingBaseFile] = useState<File | null>(null);
  const [brandingLoading, setBrandingLoading] = useState(false);

  // Options state: which values are selected per option group
  const [selections, setSelections] = useState<OptionSelection>({});
  // Tailles de vêtements : système affiché (onglet) et saisie d'une taille personnalisée.
  const [sizeTab, setSizeTab] = useState<'lettres' | 'autres' | 'perso'>('lettres');
  const [otherSizeSystem, setOtherSizeSystem] = useState<string | null>(null);
  const [customSize, setCustomSize] = useState('');
  const [showAllColors, setShowAllColors] = useState<Record<string, boolean>>({});
  // Montres : combinaison de couleurs saisie par le vendeur (« Cadran blanc / Bracelet noir »).
  const [customColorInput, setCustomColorInput] = useState('');
  const [customColorError, setCustomColorError] = useState('');
  // Old colour × print product being edited — see buildStockDimensions.
  const [crossColorPrint, setCrossColorPrint] = useState(false);

  // Contenance ou senteur en cours de saisie, par groupe d'options.
  const [freeInputs, setFreeInputs] = useState<Record<string, string>>({});
  const [freeError, setFreeError] = useState('');
  const [measureUnit, setMeasureUnit] = useState<MeasureUnit>('ml');
  // Prix par quantité (« 3 pour 2 500 »), réglés par la vendeuse.
  const [tierDrafts, setTierDrafts] = useState<TierDraft[]>([]);
  // Livrable en 4 heures ? (null : pas encore répondu), délai sinon, article offert.
  const [urgentOk, setUrgentOk] = useState<boolean | null>(null);
  const [readyDays, setReadyDays] = useState('');
  const [giftId, setGiftId] = useState('');
  // « Préciser » (facultatif) quand « Autre » est choisi dans une
  // caractéristique descriptive, par identifiant de groupe. Enregistré dans la
  // valeur elle-même : « Autre (turban en wax) » (src/lib/otherOption.ts).
  const [otherDetails, setOtherDetails] = useState<Record<string, string>>({});
  // Brumes: free-text scent notes, comma-separated (ex. "caramel, vanille
  // fouettée, cassonade") — descriptive only, saved under its own
  // descriptive_attributes key, never a variant dimension.
  const [notesInput, setNotesInput] = useState('');

  // Fournisseur — official Ezial shop only (sellerShopIsOfficial, from
  // shops.is_official — never the shop's displayed name). Free text, stored
  // in its own RLS-protected table (product_suppliers), never shown to
  // customers or other shops. See fetchProductSupplier/saveProductSupplier.
  // Désormais une fiche fournisseur (liste déroulante) + prix fournisseur obligatoire quand un fournisseur est choisi.
  const [supplierId, setSupplierId] = useState('');
  const [initialSupplierId, setInitialSupplierId] = useState('');
  const [supplierChoices, setSupplierChoices] = useState<SupplierChoice[]>([]);
  const [suppliersLoaded, setSuppliersLoaded] = useState(false);
  const [supplierCost, setSupplierCost] = useState('');
  const [costPerVariant, setCostPerVariant] = useState(false);
  const [variantCosts, setVariantCosts] = useState<Record<string, string>>({});
  const [newSupplierOpen, setNewSupplierOpen] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierBusy, setNewSupplierBusy] = useState(false);
  const [newSupplierError, setNewSupplierError] = useState('');

  useEffect(() => {
    if (!sellerShopIsOfficial) return;
    let cancelled = false;
    void fetchSupplierChoices().then((r) => { if (!cancelled) { setSupplierChoices(r.choices); setSuppliersLoaded(r.supported); } });
    return () => { cancelled = true; };
  }, [sellerShopIsOfficial]);

  // Baya : proposée seulement quand la base enregistre le tour de taille (voir waistSupport.ts).
  const [waistSupported, setWaistSupported] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void isWaistMeasureSupported().then((ok) => { if (!cancelled) setWaistSupported(ok); });
    return () => { cancelled = true; };
  }, []);

  // "Fait à la main" — a product-wide characteristic, independent of
  // category/subcategory (never replaces either). Stored the same way as
  // every other descriptive characteristic, under its own fixed
  // descriptive_attributes key ("Fait à la main": ["Oui"]) — no new column.
  // searchProducts() also boosts handmade products for a "made in senegal"
  // query, so this single flag is what connects a product to that section.
  const [isHandmade, setIsHandmade] = useState(false);

  // Price by option toggle
  const [priceByOption, setPriceByOption] = useState(false);

  // Promotion (products.is_promo/promo_price/promo_start/promo_end) — the
  // % discount is always derived from price vs promoPrice, never stored or
  // typed in by hand.
  const [isPromo, setIsPromo] = useState(false);
  const [promoPrice, setPromoPrice] = useState('');
  const [promoStart, setPromoStart] = useState('');
  const [promoEnd, setPromoEnd] = useState('');

  // Tissus only (products.fabric_type/sale_mode/availability_status) — see
  // the Phase 1 migration. Stay empty/unused for every other category.
  const [fabricType, setFabricType] = useState('');
  const [saleMode, setSaleMode] = useState<FabricSaleMode | ''>('');
  const [availabilityStatus, setAvailabilityStatus] = useState<FabricAvailabilityStatus | ''>('');

  // Stock + price per combination (used when the product has real variants)
  const [comboData, setComboData] = useState<Record<string, { stock: number; price: number }>>({});
  // Plain stock (used when the product has no variant dimension at all)
  const [simpleStock, setSimpleStock] = useState('');
  // « Marquer comme épuisé » : les quantités d'avant sont gardées pour « Remettre en stock ».
  const [stockBeforeSoldOut, setStockBeforeSoldOut] = useState<{ combos: Record<string, { stock: number; price: number }>; simple: string } | null>(null);
  const stockSectionRef = useRef<HTMLDivElement | null>(null);

  // Loads the real product once, then reconstructs every piece of form
  // state from it: category/subcategory (which together with "Type de
  // produit" drive computeOptionGroups), descriptive_attributes for purely
  // descriptive groups, and each variant row's attributes for the true
  // variant dimensions (taille/couleur/volume/longueur/densité) — grouped
  // back into `selections` and `comboData` the same way the live form
  // would have produced them.
  useEffect(() => {
    if (!loadProductId || !sellerSupabaseShopId) { setLoadingExisting(false); return; }
    let cancelled = false;
    setLoadingExisting(true);
    setLoadError('');
    fetchProductForEdit(loadProductId, sellerSupabaseShopId).then((data) => {
      if (cancelled) return;
      // Brouillon mémorisé supprimé ou publié depuis : on l'oublie, formulaire vierge.
      if (!productId && (!data || data.status !== 'draft')) {
        forgetDraftId(safeLocalStorage(), sellerSupabaseShopId, loadProductId);
        setResumeDraftId(null);
        setLoadingExisting(false);
        return;
      }
      if (!data) {
        setLoadError("Produit introuvable ou inaccessible.");
        setLoadingExisting(false);
        return;
      }

      setExistingProductId(data.id);
      if (sellerShopIsOfficial) {
        const loadedProductId = data.id;
        void (async () => {
          const [costs, list] = await Promise.all([fetchProductSupplierCosts(loadedProductId), fetchSupplierChoices()]);
          if (cancelled || !costs) return;
          // Fiche d'avant la migration sans rattachement : rapprochée par son nom.
          const matched = costs.supplierId ?? (costs.supplierName ? list.choices.find((c) => c.name.trim().toLowerCase() === costs.supplierName!.trim().toLowerCase())?.id ?? null : null);
          setSupplierId(matched ?? '');
          setInitialSupplierId(costs.supplierId ?? '');
          setSupplierCost(costs.productCost === null ? '' : String(costs.productCost));
          const perVariant: Record<string, string> = {};
          for (const v of costs.variants) if (v.cost !== null) perVariant[variantKey(v.attributes)] = String(v.cost);
          setVariantCosts(perVariant);
          setCostPerVariant(Object.keys(perVariant).length > 0);
        })();
      }
      setExistingReference(data.reference);
      setExistingStatus(data.status);
      setCategoryId(data.category);
      setSubId(data.subcategory);
      setName(data.name);
      setDescription(data.description);
      setPrice(data.basePrice > 0 ? String(data.basePrice) : ''); // brouillon sans prix : champ vide
      setIsPromo(data.isPromo);
      setPromoPrice(data.promoPrice ? String(data.promoPrice) : '');
      setPromoStart(data.promoStart ?? '');
      setPromoEnd(data.promoEnd ?? '');
      setFabricType(data.fabricType ?? '');
      setSaleMode((data.saleMode as FabricSaleMode | null) ?? '');
      setAvailabilityStatus((data.availabilityStatus as FabricAvailabilityStatus | null) ?? '');
      setImages(data.images.map((img) => ({
        key: img.id,
        kind: img.mediaType === 'video' ? 'video' as const : 'image' as const,
        previewUrl: img.url,
        color: img.color,
        existing: {
          id: img.id,
          storagePath: img.storagePath,
          originalStoragePath: img.originalStoragePath,
          brandingOverlayLogoPath: img.brandingOverlay?.logoStoragePath ?? null,
          thumbnailStoragePath: img.thumbnailStoragePath,
          color: img.color,
        },
      })));

      // « Autre (…) » redevient la puce « Autre » + sa précision (otherDetails).
      const loadedOtherDetails: Record<string, string> = {};
      const typeproduitSplit = splitOtherValues(data.descriptiveAttributes['Type de produit'] ?? []);
      const typeproduitValues = typeproduitSplit.values;
      if (typeproduitSplit.detail) loadedOtherDetails.typeproduit = typeproduitSplit.detail;
      const isMakeupCat = data.category === 'beaute' && data.subcategory === 'maquillage';
      const groups = computeOptionGroups(data.category, data.subcategory, typeproduitValues?.[0], isMakeupCat);
      const colorGroup = groups.find((g) => g.id === 'couleur');
      const printGroup = groups.find((g) => g.id === 'motif');
      // Saved before "un imprimé est une variante à part" (rows carrying
      // both a colour and a print): keep crossing them for this product so
      // every existing stock line keeps its exact key and quantity.
      const legacyCrossColorPrint = colorGroup !== undefined && printGroup !== undefined
        && data.variants.some((v) => Boolean(v.attributes[colorGroup.label]) && Boolean(v.attributes[printGroup.label]));

      const newSelections: OptionSelection = {};
      if (typeproduitValues && typeproduitValues.length > 0) newSelections.typeproduit = typeproduitValues;

      for (const g of groups) {
        if (g.id === 'typeproduit') continue;
        if (VARIANT_DIMENSION_IDS.has(g.id)) {
          const values = new Set<string>();
          for (const v of data.variants) { const val = v.attributes[g.label]; if (val) values.add(val); }
          if (values.size > 0) newSelections[g.id] = [...values];
        } else {
          const { values, detail } = splitOtherValues(data.descriptiveAttributes[g.label] ?? []);
          if (values.length > 0) newSelections[g.id] = values;
          if (detail) loadedOtherDetails[g.id] = detail;
        }
      }
      // Combined "Couleur / Imprimé" values go back to the chip group they
      // come from. A name offered by both lists (e.g. "Multicolore" for
      // bijoux) is restored in both — the combined dimension, and so every
      // stock line, comes out exactly the same.
      if (colorGroup || printGroup) {
        const colorValues = new Set(newSelections.couleur ?? []);
        const printValues = new Set(newSelections.motif ?? []);
        for (const v of data.variants) {
          const val = v.attributes[COLOR_PRINT_VARIANT_KEY];
          if (!val) continue;
          const inColors = colorGroup?.options.includes(val) ?? false;
          const inPrints = printGroup?.options.includes(val) ?? false;
          if (inColors) colorValues.add(val);
          if (inPrints) printValues.add(val);
          if (!inColors && !inPrints) {
            if (colorGroup && (getColor(val) || !printGroup || allowsCustomColorCombos(data.category ?? '', data.subcategory ?? ''))) colorValues.add(val);
            else printValues.add(val);
          }
        }
        if (colorGroup && colorValues.size > 0) newSelections.couleur = [...colorValues];
        if (printGroup && printValues.size > 0) newSelections.motif = [...printValues];
      }
      setSelections(newSelections);
      setOtherDetails(loadedOtherDetails);
      setCrossColorPrint(legacyCrossColorPrint);
      setTierDrafts(data.quantityPrices.map((t, i) => ({ key: `t${i}`, value: t.value ?? '', qty: String(t.qty), price: String(t.price) })));
      setUrgentOk(data.urgentOk);
      setReadyDays(data.readyDays ? String(data.readyDays) : '');
      setGiftId(data.giftProductId ?? '');

      if (data.category === 'parfums' && data.subcategory === 'huiles-brumes') {
        setNotesInput((data.descriptiveAttributes['Notes'] ?? []).join(', '));
      }
      setIsHandmade((data.descriptiveAttributes['Fait à la main'] ?? []).includes('Oui'));

      // BUG FIX: a product only ever uses SOME of the variant dimensions a
      // category makes available (e.g. only "Couleur", never "Taille", for a
      // one-size bag) — requiring every variantDimGroups entry to be present
      // on each variant silently dropped that variant's stock into nowhere
      // (it never matched any key `combinations` could look up), which is
      // exactly what made an edited product's stock read back as 0. Only the
      // dimensions this product actually selected (newSelections) are used
      // to build each variant's key, matching how buildVariantRows/
      // `combinations` build their dimensions (buildStockDimensions, same
      // colour/print rule, same legacy flag) from non-empty selections.
      const loadedDimensions = buildStockDimensions(groups, (id) => newSelections[id] ?? [], legacyCrossColorPrint);
      const newComboData: Record<string, { stock: number; price: number }> = {};
      let anyPriceDiffers = false;
      for (const v of data.variants) {
        const parts = loadedDimensions.map((d) => variantValueFor(v.attributes, d)).filter((p): p is string => Boolean(p));
        if (parts.length === 0 || parts.length !== loadedDimensions.length) continue;
        newComboData[parts.join('|')] = { stock: v.stock, price: v.price };
        if (v.price !== data.basePrice) anyPriceDiffers = true;
      }
      setComboData(newComboData);
      setPriceByOption(anyPriceDiffers);

      if (Object.keys(newComboData).length === 0) {
        setSimpleStock(String(data.variants[0]?.stock ?? 0));
      }

      setLoadingExisting(false);
    }).catch(() => {
      if (cancelled) return;
      setLoadError('Chargement impossible.');
      setLoadingExisting(false);
    });
    return () => { cancelled = true; };
  }, [productId, loadProductId, sellerSupabaseShopId, sellerShopIsOfficial]);

  const selectedCategory = categoryId ? categoryMap[categoryId as CategoryId] : null;
  const selectedTypeProduit = selections.typeproduit?.[0];
  const isTissus = categoryId === 'tissus';

  // Used by toggleSingleChoice to know which extra selections to clear when
  // "Type de produit" changes — computeOptionGroups derives the same
  // category-specific conditions to decide which groups actually render.
  const isEncensMaison = categoryId === 'parfums' && subId === 'encens-parfums-maison';
  const isManucurePedicure = categoryId === 'beaute' && subId === 'mains-et-pieds';

  // Brumes: a simple free-text "Notes" field (caramel, vanille fouettée...)
  // — descriptive only, not a chip list, since scent notes aren't a fixed
  // enum. Handled as its own input further below, not via optionGroups.
  const showsNotes = categoryId === 'parfums' && subId === 'huiles-brumes';

  const isMakeup = categoryId === 'beaute' && subId === 'maquillage';

  const optionGroups: FilterGroup[] = useMemo(
    () => computeOptionGroups(categoryId, subId, selectedTypeProduit, isMakeup),
    [categoryId, subId, selectedTypeProduit, isMakeup],
  );

  // Only "true" variant dimensions (taille, couleur, volume, longueur,
  // densité) generate stock/price combinations — everything else (style, type,
  // besoin, notes olfactives...) is purely descriptive.
  const multiChoiceGroups = optionGroups.filter((g) => VARIANT_DIMENSION_IDS.has(g.id));
  // Same split, named for where each renders in the form: descriptive
  // classification groups surface right under Catégorie/Sous-catégorie,
  // true variant dimensions surface near Photos/Stock (see the render below).
  const classificationGroups = optionGroups.filter((g) => !VARIANT_DIMENSION_IDS.has(g.id));
  const variantGroups = multiChoiceGroups;

  const effectiveValues = (groupId: string): string[] => resolveEffectiveValues(selections, groupId);

  // The real stock dimensions (one per product_variants.attributes key):
  // colours and prints merge into one as soon as both are selected.
  const stockDimensions = useMemo(
    () => buildStockDimensions(optionGroups, (groupId) => resolveEffectiveValues(selections, groupId), crossColorPrint),
    [optionGroups, selections, crossColorPrint],
  );
  const colorValues = stockDimensions.find((d) => d.isColor)?.values ?? stockDimensions.find((d) => d.id === 'motif')?.values ?? [];
  // Valeurs qui ont leur propre photo : les couleurs, sinon les senteurs.
  const photoValues = colorValues.length > 0 ? colorValues : stockDimensions.find((d) => d.id === 'senteur')?.values ?? [];
  // Prix par quantité : réservé à une contenance quand l'article en a plusieurs.
  const tierOption = stockDimensions.find((d) => d.id === 'volume' && d.values.length > 1) ?? null;
  const colorPrintMerged = stockDimensions.some((d) => d.id === COLOR_PRINT_DIMENSION_ID);
  const showsLegacyColorPrintNotice = crossColorPrint
    && effectiveValues('couleur').length > 0 && effectiveValues('motif').length > 0;

  // Generate combinations from the stock dimensions (cartesian product)
  const combinations: Combo[] = useMemo(() => {
    return cartesianProduct(stockDimensions).map((parts) => ({
      key: parts.join('|'),
      label: parts.join(' / '),
      parts,
      stock: comboData[parts.join('|')]?.stock ?? 0,
      price: comboData[parts.join('|')]?.price ?? (parseInt(price) || 0),
    }));
  }, [stockDimensions, comboData, price]);

  const totalStock = useMemo(() => {
    if (combinations.length > 0) {
      return combinations.reduce((sum, c) => sum + (comboData[c.key]?.stock ?? 0), 0);
    }
    return Math.max(0, parseInt(simpleStock) || 0);
  }, [combinations, comboData, simpleStock]);

  // Épuisé = aucun exemplaire en stock (même règle que la fiche client : stock total à 0).
  const isSoldOut = totalStock === 0;
  // Contrôle affiché seulement quand il a un sens : produit en stock, ou déjà épuisé (modification / épuisé à l'instant).
  const showAvailabilityControl = !loadingExisting && (totalStock > 0 || isEditing || stockBeforeSoldOut !== null);

  const markSoldOut = () => {
    setStockBeforeSoldOut({ combos: comboData, simple: simpleStock });
    setComboData((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, { ...v, stock: 0 }])));
    setSimpleStock('0');
  };

  const restock = () => {
    const before = stockBeforeSoldOut;
    const hadStock = before && (Object.values(before.combos).some((c) => c.stock > 0) || (parseInt(before.simple) || 0) > 0);
    if (before && hadStock) {
      setComboData(before.combos);
      setSimpleStock(before.simple);
      setStockBeforeSoldOut(null);
      return;
    }
    // Aucune quantité connue : on n'en invente pas, on amène le vendeur à les saisir.
    stockSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    stockSectionRef.current?.querySelector<HTMLInputElement>('input[type="number"]')?.focus();
  };

  // === Handlers ===

  const totalMediaCount = images.length + pendingCropFiles.length;
  const videoCount = images.filter((i) => i.kind === 'video').length;

  // New photos go through the crop/reposition step (ImageCropModal) before
  // they're added to the gallery — queued one at a time so only one modal
  // is ever open, however many files were selected at once.
  const handleAddFiles = (files: FileList | null) => {
    if (!files) return;
    const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    const room = MAX_PRODUCT_MEDIA_ITEMS - totalMediaCount;
    if (room <= 0) { setImageActionError(`Limite de ${MAX_PRODUCT_MEDIA_ITEMS} médias atteinte.`); return; }
    const accepted = imageFiles.slice(0, room);
    setImageActionError(accepted.length < imageFiles.length ? `${accepted.length} photo(s) ajoutée(s) : limite de ${MAX_PRODUCT_MEDIA_ITEMS} atteinte.` : '');
    if (accepted.length > 0) setPendingCropFiles((prev) => [...prev, ...accepted]);
  };

  const handleCropConfirm = (blob: Blob) => {
    const file = croppedPhotoFile(blob);
    setImages((prev) => [...prev, { key: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`, kind: 'image', previewUrl: URL.createObjectURL(file), file }]);
    setPendingCropFiles((prev) => prev.slice(1));
  };
  const handleCropCancel = () => setPendingCropFiles((prev) => prev.slice(1));

  const handleAddVideo = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setImageActionError('');
    setVideoNotice('');
    setLongVideo(null);
    if (videoJob) return;
    if (videoCount >= MAX_PRODUCT_VIDEOS) { setImageActionError('Une seule vidéo par produit.'); return; }
    if (totalMediaCount >= MAX_PRODUCT_MEDIA_ITEMS) { setImageActionError(`Limite de ${MAX_PRODUCT_MEDIA_ITEMS} médias atteinte.`); return; }
    // iPhone/iPad can hand over 'video/x-m4v' or an empty file.type: the
    // format is then recognised from the extension (.mp4, .m4v, .mov, .webm).
    const contentType = resolveVideoContentType(file);
    if (!contentType) { setImageActionError('Formats acceptés : MP4, MOV, M4V, WebM.'); return; }
    if (file.size > MAX_VIDEO_SOURCE_MB * 1024 * 1024) {
      setImageActionError(`Vidéo trop lourde (${formatMo(file.size)}) : ${MAX_VIDEO_SECONDS} s maximum.`);
      return;
    }
    await optimizeAndAddVideo(file, false);
  };

  // Optimise la vidéo (MP4 H.264 720p, index en tête, couverture) puis l'ajoute à
  // la galerie. La bibliothèque de transcodage n'est chargée qu'ici.
  const optimizeAndAddVideo = async (file: File, trimToLimit: boolean) => {
    const controller = new AbortController();
    videoAbort.current = controller;
    setVideoJob({ progress: 0 });
    try {
      const { optimizeVideo } = await import('@/lib/videoOptimize');
      const result = await optimizeVideo(file, {
        signal: controller.signal,
        trimToLimit,
        onProgress: (progress) => setVideoJob({ progress }),
      });
      // Same bytes, but carrying its real type — that's what Supabase Storage
      // stores (and later serves) as the video's Content-Type.
      const typedFile = withContentType(result.file, resolveVideoContentType(result.file) ?? 'video/mp4');
      setImages((prev) => [...prev, {
        key: `local-video-${Date.now()}`,
        kind: 'video',
        previewUrl: URL.createObjectURL(typedFile),
        file: typedFile,
        coverFile: result.cover ?? undefined,
        coverUrl: result.cover ? URL.createObjectURL(result.cover) : undefined,
      }]);
      const parts: string[] = [];
      if (result.keptOriginal) parts.push(`Vidéo gardée telle quelle (${formatMo(result.afterBytes)}).`);
      else if (result.plan === 'keep') parts.push(`Vidéo ajoutée (${formatMo(result.afterBytes)}).`);
      else parts.push(`Vidéo optimisée : ${sizeSummary(result.beforeBytes, result.afterBytes)}.`);
      if (result.audioDropped) parts.push('Son non conservé : vidéo muette.');
      setVideoNotice(parts.join(' '));
    } catch (err) {
      const failure = err as Partial<VideoOptimizeError>;
      if (failure.code === 'canceled') setVideoNotice('Optimisation annulée.');
      else if (failure.code === 'too_long') setLongVideo({ file, durationSec: failure.durationSec ?? 0 });
      else setImageActionError(err instanceof Error && failure.code ? err.message : 'Vidéo non préparée. Essayez plus court (30 s max).');
    } finally {
      if (videoAbort.current === controller) videoAbort.current = null;
      setVideoJob(null);
    }
  };

  // The main photo (products' is_primary row) is the first PHOTO in the
  // gallery, never a video: the seller list, seller orders and admin views
  // render the primary row in an <img>, so a video placed first must not
  // take that role.
  const firstImageKeyOf = (list: MediaItem[]): string | undefined => list.find((i) => i.kind === 'image')?.key;
  const firstImageKey = firstImageKeyOf(images);

  // Persists sort_order + is_primary for every already-persisted (existing)
  // row in one pass, matching the array order shown in the form — called
  // after any reorder, primary change or removal so Supabase never drifts
  // from what the seller sees.
  const persistExistingOrder = (list: MediaItem[]) => {
    if (!existingProductId) return;
    const primaryKey = firstImageKeyOf(list);
    const rows = list
      .map((img, i) => (img.existing ? { id: img.existing.id, sortOrder: i, isPrimary: img.key === primaryKey } : null))
      .filter((r): r is { id: string; sortOrder: number; isPrimary: boolean } => Boolean(r));
    if (rows.length > 0) {
      reorderProductMedia(rows).then((r) => { if (r.error) setImageActionError(r.error); });
    }
  };

  const moveImage = (key: string, direction: -1 | 1) => {
    const idx = images.findIndex((i) => i.key === key);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= images.length) return;
    const next = [...images];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    setImages(next);
    persistExistingOrder(next);
  };

  // Removing a photo/video that's already a real Supabase product_images
  // row deletes the Storage file(s) — main, plus original + logo when a
  // branding overlay was applied — and the row itself immediately, never
  // left dangling.
  const removeImage = async (key: string) => {
    const target = images.find((img) => img.key === key);
    if (!target) return;
    setImageActionError('');
    if (target.existing) {
      const result = await deleteProductImage(target.existing.id, target.existing.storagePath, [
        target.existing.originalStoragePath,
        target.existing.brandingOverlayLogoPath,
        target.existing.thumbnailStoragePath,
      ]);
      if (result.error) {
        setImageActionError(result.error);
        return;
      }
    }
    const next = images.filter((img) => img.key !== key);
    setImages(next);
    persistExistingOrder(next);
  };

  const setPrimaryImage = (key: string) => {
    const img = images.find((i) => i.key === key);
    if (!img) return;
    const next = [img, ...images.filter((i) => i.key !== key)];
    setImages(next);
    persistExistingOrder(next);
  };

  // Opens the branding modal on the plain (un-composited) version of a
  // photo: a not-yet-uploaded item already has it locally (`originalFile`
  // if it was branded before, else `file` itself); an already-persisted
  // one has to be fetched back from Storage first since only its URL is
  // known client-side.
  const openBranding = async (item: MediaItem) => {
    setImageActionError('');
    if (item.file) {
      setBrandingBaseFile(item.originalFile ?? item.file);
      setBrandingTargetKey(item.key);
      return;
    }
    if (item.existing) {
      setBrandingLoading(true);
      try {
        const sourceUrl = item.existing.originalStoragePath ? resolveImageUrl(item.existing.originalStoragePath) : item.previewUrl;
        const res = await fetch(sourceUrl);
        const blob = await res.blob();
        setBrandingBaseFile(new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' }));
        setBrandingTargetKey(item.key);
      } catch {
        setImageActionError('Photo non chargée.');
      } finally {
        setBrandingLoading(false);
      }
    }
  };

  // Applying a logo to an already-persisted photo deletes that row/files
  // immediately (same "immediate" pattern as removeImage) and turns the
  // item into a fresh not-yet-uploaded one carrying the composite — it's
  // inserted as new, in the same array position, when the form is saved.
  const handleBrandingConfirm = async (result: OverlayResult) => {
    const target = images.find((i) => i.key === brandingTargetKey);
    if (!target) return;
    const compositeFile = new File([result.compositeBlob], `photo-branded-${Date.now()}.jpg`, { type: 'image/jpeg' });
    const originalFile = brandingBaseFile ?? target.originalFile ?? target.file;
    if (target.existing) {
      const del = await deleteProductImage(target.existing.id, target.existing.storagePath, [
        target.existing.originalStoragePath,
        target.existing.brandingOverlayLogoPath,
        target.existing.thumbnailStoragePath,
      ]);
      if (del.error) {
        setImageActionError(del.error);
        setBrandingTargetKey(null);
        setBrandingBaseFile(null);
        return;
      }
    }
    setImages((prev) => prev.map((img) => (img.key === target.key ? {
      ...img,
      previewUrl: URL.createObjectURL(compositeFile),
      file: compositeFile,
      originalFile: originalFile ?? undefined,
      logoFile: result.logoFile,
      brandingOverlay: result.overlay,
      existing: undefined,
    } : img)));
    setBrandingTargetKey(null);
    setBrandingBaseFile(null);
  };

  // Replace-with-a-new-file and re-crop-the-current-photo both end up doing
  // the same thing: open the crop modal on some source file, then swap the
  // item's content for whatever comes out of it. They share this one
  // target/source pair and confirm/cancel pair rather than duplicating the
  // "delete old persisted row, then splice in a fresh local item" logic
  // twice.
  const [recropTargetKey, setRecropTargetKey] = useState<string | null>(null);
  const [recropSourceFile, setRecropSourceFile] = useState<File | null>(null);
  const [recropLoading, setRecropLoading] = useState(false);

  const openRecrop = async (item: MediaItem) => {
    setImageActionError('');
    if (item.file) {
      setRecropSourceFile(item.file);
      setRecropTargetKey(item.key);
      return;
    }
    if (item.existing) {
      setRecropLoading(true);
      try {
        const res = await fetch(item.previewUrl);
        const blob = await res.blob();
        setRecropSourceFile(new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' }));
        setRecropTargetKey(item.key);
      } catch {
        setImageActionError('Photo non chargée.');
      } finally {
        setRecropLoading(false);
      }
    }
  };

  // "Remplacer" picks a brand-new file, then routes it through the same
  // crop step as any newly-added photo before it replaces the old content.
  const handleReplaceFile = (key: string, files: FileList | null) => {
    const file = files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setImageActionError('');
    setRecropSourceFile(file);
    setRecropTargetKey(key);
  };

  // Confirming either flow deletes the old persisted row/files immediately
  // (a re-crop or a replacement both change storage_path's actual content,
  // so the old object can never be kept) and turns the item into a fresh
  // not-yet-uploaded one — inserted as new, in the same array position, on
  // save. Any prior branding is dropped: the vendor re-applies the logo
  // (Sparkles button) if they still want it on the new crop.
  const handleRecropConfirm = async (blob: Blob) => {
    const target = images.find((i) => i.key === recropTargetKey);
    if (!target) { setRecropTargetKey(null); setRecropSourceFile(null); return; }
    const newFile = croppedPhotoFile(blob);
    if (target.existing) {
      const del = await deleteProductImage(target.existing.id, target.existing.storagePath, [
        target.existing.originalStoragePath,
        target.existing.brandingOverlayLogoPath,
        target.existing.thumbnailStoragePath,
      ]);
      if (del.error) {
        setImageActionError(del.error);
        setRecropTargetKey(null);
        setRecropSourceFile(null);
        return;
      }
    }
    setImages((prev) => prev.map((img) => (img.key === target.key ? {
      ...img,
      previewUrl: URL.createObjectURL(newFile),
      file: newFile,
      originalFile: undefined,
      logoFile: undefined,
      brandingOverlay: undefined,
      existing: undefined,
    } : img)));
    setRecropTargetKey(null);
    setRecropSourceFile(null);
  };
  const handleRecropCancel = () => { setRecropTargetKey(null); setRecropSourceFile(null); };

  const toggleSingleChoice = (groupId: string, value: string) => {
    setSelections((prev) => {
      const current = prev[groupId] ?? [];
      const next: OptionSelection = { ...prev, [groupId]: current[0] === value ? [] : [value] };
      // Changing "Type de produit" invalidates choices tied to the previous
      // type: maquillage shades depend on it, so does everything shown for
      // Encens & Parfums de maison (Type/Volume/Notes vary per type — e.g.
      // never leave "Gowé" saved after switching to Parfum d'ambiance), and
      // so does Longueur/Forme/Style for Manucure & Pédicure (never leave
      // "Carré" saved after switching away from Faux ongles).
      if (groupId === 'typeproduit') {
        next.couleur = [];
        if (isEncensMaison) {
          next.typeencens = [];
          next.volume = [];
          next.notesambiance = [];
        }
        if (isManucurePedicure) {
          next.longueurongles = [];
          next.formeongles = [];
          next.styleongles = [];
        }
      }
      return next;
    });
    if (groupId === 'typeproduit') {
      setComboData({});
      if (isEncensMaison) { setFreeInputs({}); setTierDrafts([]); }
      setOtherDetails((prev) => {
        const next = { ...prev };
        for (const id of ['typeencens', 'notesambiance', 'longueurongles', 'formeongles', 'styleongles', 'typedecils', 'effet', 'longueurdescils', 'matieredescils']) delete next[id];
        return next;
      });
    }
  };

  const toggleMultiChoice = (groupId: string, value: string) => {
    setSelections((prev) => {
      const current = prev[groupId] ?? [];
      // Type de peau : « Tous types de peau » exclut les autres choix (et inversement).
      if (groupId === 'peau') return { ...prev, peau: toggleSkinType(current, value) };
      return {
        ...prev,
        [groupId]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value],
      };
    });
  };

  const updateComboStock = (key: string, stock: number) => {
    setComboData((prev) => ({
      ...prev,
      [key]: { ...(prev[key] ?? { stock: 0, price: parseInt(price) || 0 }), stock: Math.max(0, stock) },
    }));
  };

  const updateComboPrice = (key: string, priceVal: number) => {
    setComboData((prev) => ({
      ...prev,
      [key]: { ...(prev[key] ?? { stock: 0, price: 0 }), price: Math.max(0, priceVal) },
    }));
  };

  // When category/subcategory changes, reset selections
  const handleCategoryChange = (newCatId: string) => {
    setCategoryId(newCatId);
    setSubId('');
    setSelections({});
    setOtherDetails({});
    setCustomColorInput('');
    setCustomColorError('');
    setComboData({});
    setShowAllColors({});
    setFreeInputs({});
    setTierDrafts([]);
    setCrossColorPrint(false);
  };

  const handleSubCategoryChange = (newSubId: string) => {
    setSubId(newSubId);
    setSelections({});
    setOtherDetails({});
    setCustomColorInput('');
    setCustomColorError('');
    setComboData({});
    setFreeInputs({});
    setTierDrafts([]);
    setCrossColorPrint(false);
  };

  // Prix d'une pièce pour la contenance visée par un lot (le plus bas), pour signaler un lot mal réglé.
  const tierProblem = (d: TierDraft): string | null => {
    const at = tierOption ? stockDimensions.indexOf(tierOption) : -1;
    const base = parseInt(price) || 0;
    const prices = priceByOption ? combinations.filter((c) => at < 0 || d.value === '' || c.parts[at] === d.value).map((c) => c.price).filter((n) => n > 0) : [base];
    return tierDraftError(d, prices.length > 0 ? Math.min(...prices) : base);
  };
  const quantityPrices = () => (isTissus ? [] : tiersFromDrafts(tierDrafts.filter((d) => !tierProblem(d)), tierOption?.label ?? null, tierOption?.values ?? []));

  // Returns the error map directly (not just a boolean) so the caller can
  // build a clear, visible summary of exactly which field is blocking
  // submission — the previous inline-only errors were easy to miss on a
  // long, scrollable form, making a correctly-working "Publier" button
  // look broken when a required field above the fold was simply empty.
  // Un brouillon s'enregistre toujours, même incomplet (demande de la
  // personne, 27 déc. 2026) : seul « Publier » exige les champs — voir
  // blockingProductErrors (src/lib/productDraftCore.ts).
  const validate = (status: 'draft' | 'published'): Record<string, string> => {
    const e: Record<string, string> = {};
    if (!categoryId) e.category = 'Catégorie obligatoire';
    if (!name.trim()) e.name = 'Nom obligatoire';
    if (!description.trim()) e.description = 'Description obligatoire';
    if (!price || parseInt(price) <= 0) e.price = 'Prix obligatoire';
    if (isPromo) {
      const promo = parseInt(promoPrice) || 0;
      const base = parseInt(price) || 0;
      if (!promoPrice || promo <= 0) e.promoPrice = 'Prix promo obligatoire.';
      else if (base > 0 && promo >= base) e.promoPrice = 'Doit être inférieur au prix de base.';
      if (promoStart && promoEnd && promoStart > promoEnd) e.promoEnd = 'La fin doit suivre le début.';
    }
    if (urgentOk === null) e.urgentOk = 'Répondez par oui ou par non.';
    if (!isTissus && tierDrafts.some((d) => tierProblem(d))) e.quantityPrices = 'Corrigez les prix par quantité.';
    if (!images.some((img) => img.kind === 'image')) e.images = 'Ajoutez une photo.';
    // Pas de bijoux en or véritable (la base le refuse aussi : règle non contournable).
    if (isRealGoldJewelry({ category: categoryId, name, description, descriptiveAttributes: { ...buildDescriptiveAttributes(), Couleur: selections.couleur ?? [] } })) e.gold = GOLD_JEWELRY_MESSAGE;
    if (isTissus) {
      if (!fabricType) e.fabricType = 'Type de tissu obligatoire';
      if (!saleMode) e.saleMode = 'Mode de vente obligatoire';
      if (!availabilityStatus) e.availabilityStatus = 'Disponibilité obligatoire';
    }
    if (sellerShopIsOfficial) {
      if (supplierId) {
        const parsed = parseUnitCost(supplierCost);
        if (parsed.error) e.supplierCost = parsed.error;
        else if (parsed.value === null) e.supplierCost = 'Prix fournisseur obligatoire.';
        if (costPerVariant) {
          for (const raw of Object.values(variantCosts)) {
            const pv = parseUnitCost(raw);
            if (pv.error) { e.supplierCost = pv.error; break; }
          }
        }
      }
    }
    const blocking = blockingProductErrors(e, status);
    setErrors(blocking);
    return blocking;
  };

  // Only the true variant dimensions (stockDimensions) become
  // product_variants rows; everything else is descriptive-only. Each combo's
  // parts are paired back up with the dimension that produced them to build
  // `attributes`, e.g. {"Taille":"M","Couleur":"Noir"} or
  // {"Taille":"M","Couleur / Imprimé":"Léopard"}.
  const buildVariantRows = (): { attributes: Record<string, string>; price: number; stock: number }[] => {
    const basePrice = parseInt(price) || 0;
    // Tissus never has per-combination stock typed in by the seller (the
    // "En stock" card is replaced by Disponibilité — see below) — every row
    // gets the same computed value: a real, hard cap of 1 only for a
    // single physical piece sold whole (sale_mode 'piece' + 'unique'),
    // reusing create_order()'s existing generic stock check as the real
    // enforcement (verified: it already blocks a second purchase). Every
    // other combination — including 'unique' + mètre/kilogramme, which is
    // NOT a single indivisible unit — gets a large sentinel: these four
    // statuses are a displayed badge, never a real depletion counter, per
    // the client's own explicit instruction.
    const fabricStock = saleMode === 'piece' && availabilityStatus === 'unique' ? 1 : 99999;

    // No variant dimension selected: still one product_variants row, with
    // empty attributes and the base price/stock — never left without a row.
    if (stockDimensions.length === 0) {
      return [{ attributes: {}, price: basePrice, stock: isTissus ? fabricStock : Math.max(0, parseInt(simpleStock) || 0) }];
    }

    // Keyed by each dimension's label — the group's own label, or
    // "Couleur / Imprimé" for the merged colour/print dimension.
    return cartesianProduct(stockDimensions).map((parts) => {
      const key = parts.join('|');
      const attributes: Record<string, string> = {};
      stockDimensions.forEach((d, i) => { attributes[d.label] = parts[i]; });
      return {
        attributes,
        // "Le prix change selon les options" OFF → every row gets base_price,
        // regardless of any stale per-combo price left from when it was ON.
        // Always off for Tissus (the toggle itself isn't shown — see below),
        // so this already falls through to basePrice for every combination.
        price: priceByOption ? (comboData[key]?.price ?? basePrice) : basePrice,
        stock: isTissus ? fabricStock : (comboData[key]?.stock ?? 0),
      };
    });
  };

  // Prix fournisseur à enregistrer : le prix par variante n'est envoyé que si l'option est active.
  const buildSupplierInput = () => {
    const perVariant: Record<string, number | null> = {};
    if (costPerVariant) for (const [k, raw] of Object.entries(variantCosts)) perVariant[k] = parseUnitCost(raw).value;
    return { supplierId: supplierId || null, previousSupplierId: initialSupplierId || null, productCost: parseUnitCost(supplierCost).value, variantCosts: perVariant };
  };

  const addNewSupplier = async () => {
    setNewSupplierError('');
    setNewSupplierBusy(true);
    const res = await createSupplierStub(newSupplierName);
    if (res.error || !res.id) { setNewSupplierBusy(false); setNewSupplierError(res.error ?? 'Création impossible.'); return; }
    const refreshed = await fetchSupplierChoices();
    setNewSupplierBusy(false);
    setSupplierChoices(refreshed.choices);
    setSupplierId(res.id);
    setNewSupplierName('');
    setNewSupplierOpen(false);
  };

  // Descriptive-only groups (style, type, matière, texture...) — saved for
  // display, but never split into stock lines.
  const buildDescriptiveAttributes = (): Record<string, string[]> => {
    const result: Record<string, string[]> = {};
    for (const g of optionGroups) {
      if (VARIANT_DIMENSION_IDS.has(g.id)) continue;
      // « Autre » reçoit sa précision éventuelle : « Autre (turban en wax) ».
      const values = joinOtherValues(effectiveValues(g.id), otherDetails[g.id]);
      if (values.length > 0) result[g.label] = values;
    }
    if (showsNotes && notesInput.trim()) {
      const notes = notesInput.split(',').map((n) => n.trim()).filter(Boolean);
      if (notes.length > 0) result['Notes'] = notes;
    }
    if (isHandmade) result['Fait à la main'] = ['Oui'];
    return result;
  };

  // === Brouillon automatique (src/lib/productDraftCore.ts) ===
  // Vrai produit en brouillon, créé dès qu'il y a du contenu, mis à jour
  // 1,5 s après la dernière modification et à la sortie (onglet masqué,
  // fermeture, départ du formulaire). Les médias ajoutés sont téléversés et
  // rattachés au brouillon. Jamais pour un produit publié, désactivé ou signalé.
  const [draftSave, setDraftSave] = useState<DraftSaveState>('idle');
  const [autosaveTick, setAutosaveTick] = useState(0);
  const draftIdRef = useRef<string | null>(null);
  const lastSavedSigRef = useRef<string | null>(null);
  const autosaveBusyRef = useRef(false);
  const autosavePendingRef = useRef(false);
  const autosaveStoppedRef = useRef(false);
  const autosavePromiseRef = useRef<Promise<void>>(Promise.resolve());
  const attachedMediaRef = useRef(new Map<string, { file: File; existing: NonNullable<MediaItem['existing']> }>());
  const imagesRef = useRef(images);
  useEffect(() => { imagesRef.current = images; });
  useEffect(() => { if (existingProductId) draftIdRef.current = existingProductId; }, [existingProductId]);

  const draftSig = useMemo(() => draftSignature({
    categoryId, subId, name, description, price, selections, otherDetails, tierDrafts, urgentOk, readyDays, giftId, notesInput, isHandmade,
    priceByOption, isPromo, promoPrice, promoStart, promoEnd, fabricType, saleMode, availabilityStatus,
    comboData, simpleStock, crossColorPrint,
    media: images.map((i) => `${i.key}|${i.previewUrl}|${i.color ?? ''}`),
  }), [categoryId, subId, name, description, price, selections, otherDetails, tierDrafts, urgentOk, readyDays, giftId, notesInput, isHandmade,
    priceByOption, isPromo, promoPrice, promoStart, promoEnd, fabricType, saleMode, availabilityStatus,
    comboData, simpleStock, crossColorPrint, images]);
  const draftMeaningful = hasMeaningfulDraftContent({ name, description, price, mediaCount: images.length });
  const autosaveAllowed = Boolean(sellerSupabaseShopId) && canAutosaveProduct(existingStatus) && !isSaving && !loadingExisting;

  const mediaToUpload = (img: MediaItem): NewProductMedia => ({
    file: img.file as File,
    mediaType: img.kind,
    color: photoColor(img, photoValues),
    coverFile: img.coverFile,
    originalFile: img.originalFile,
    logoFile: img.logoFile,
    brandingOverlay: img.brandingOverlay,
  });

  // Photos déjà en base dont la couleur a changé (nouvelle couleur, ou couleur retirée du produit).
  const persistPhotoColors = async (list: MediaItem[]): Promise<{ error?: string }> => {
    const rows = list.flatMap((img) => (img.existing && img.kind === 'image' && photoColor(img, photoValues) !== (img.existing.color ?? null)
      ? [{ id: img.existing.id, color: photoColor(img, photoValues) }] : []));
    return rows.length > 0 ? saveProductPhotoColors(rows) : {};
  };

  const saveDraftNow = async (): Promise<void> => {
    if (autosaveStoppedRef.current || !sellerSupabaseShopId) return;
    if (!shouldAutosave({ signature: draftSig, lastSavedSignature: lastSavedSigRef.current, meaningful: draftMeaningful, allowed: autosaveAllowed })) return;
    if (autosaveBusyRef.current) { autosavePendingRef.current = true; return; }
    autosaveBusyRef.current = true;
    const signature = draftSig;
    const shopId = sellerSupabaseShopId;
    setDraftSave('saving');
    const run = (async () => {
      try {
        const list = applyAttachedMedia(images, attachedMediaRef.current);
        const fields = {
          name: name.trim(),
          description: description.trim(),
          category: categoryId,
          subcategory: subId,
          basePrice: Math.max(0, parseInt(price) || 0),
          status: 'draft' as const,
          descriptiveAttributes: buildDescriptiveAttributes(),
          variants: buildVariantRows(),
          isPromo,
          promoPrice: isPromo ? (parseInt(promoPrice) || 0) : null,
          promoStart: isPromo && promoStart ? promoStart : null,
          promoEnd: isPromo && promoEnd ? promoEnd : null,
          fabricType: isTissus ? (fabricType || null) : null,
          saleMode: isTissus ? (saleMode || null) : null,
          availabilityStatus: isTissus ? (availabilityStatus || null) : null,
          quantityPrices: quantityPrices(),
          urgentOk, readyDays: parseInt(readyDays) || null, giftProductId: giftId || null,
        };
        let id = draftIdRef.current;
        if (!id) {
          const created = await createProductInSupabase({ ...fields, shopId, shopName: sellerShopName, images: [] });
          if ('error' in created) throw new Error(created.error);
          id = created.productId;
          draftIdRef.current = id;
          setExistingProductId(id);
          setExistingReference(created.reference);
          setExistingStatus('draft');
          if (!productId) rememberDraftId(safeLocalStorage(), shopId, id);
        } else {
          const updated = await updateProductInSupabase(id, fields, { onlyIfDraft: true });
          if (updated.notDraft) {
            // Publié ou supprimé ailleurs : on ne le remet jamais en brouillon.
            autosaveStoppedRef.current = true;
            forgetDraftId(safeLocalStorage(), shopId, id);
            setDraftSave('idle');
            return;
          }
          if (updated.error) throw new Error(updated.error);
        }

        const primaryKey = firstImageKeyOf(list);
        const uploads = list
          .map((img, i) => (img.file && !img.existing ? { img, file: img.file, sortOrder: i, isPrimary: img.key === primaryKey } : null))
          .filter((x): x is { img: MediaItem; file: File; sortOrder: number; isPrimary: boolean } => Boolean(x));
        if (uploads.length > 0) {
          const added = await addProductMedia(id, uploads.map((u) => ({ media: mediaToUpload(u.img), sortOrder: u.sortOrder, isPrimary: u.isPrimary })));
          if (added.error) throw new Error(added.error);
          for (const ins of added.inserted ?? []) {
            const u = uploads[ins.index];
            const existing = { id: ins.id, storagePath: ins.storagePath, originalStoragePath: ins.originalStoragePath, brandingOverlayLogoPath: ins.brandingOverlayLogoPath, thumbnailStoragePath: ins.thumbnailStoragePath, color: photoColor(u.img, colorValues) };
            if (isUploadStillWanted(imagesRef.current, u.img.key, u.file)) {
              attachedMediaRef.current.set(u.img.key, { file: u.file, existing });
            } else {
              // Supprimé, recadré ou remplacé pendant l'envoi : pas gardé en base.
              await deleteProductImage(ins.id, ins.storagePath, [ins.originalStoragePath, ins.brandingOverlayLogoPath, ins.thumbnailStoragePath]);
            }
          }
          setImages((prev) => applyAttachedMedia(prev, attachedMediaRef.current));
          // Ordre et photo principale alignés sur ce que le vendeur voit maintenant.
          const current = applyAttachedMedia(imagesRef.current, attachedMediaRef.current);
          const currentPrimary = firstImageKeyOf(current);
          const rows = current
            .map((img, i) => (img.existing ? { id: img.existing.id, sortOrder: i, isPrimary: img.key === currentPrimary } : null))
            .filter((r): r is { id: string; sortOrder: number; isPrimary: boolean } => Boolean(r));
          if (rows.length > 0) await reorderProductMedia(rows);
        }
        const colored = await persistPhotoColors(list);
        if (colored.error) throw new Error(colored.error);
        lastSavedSigRef.current = signature;
        setDraftSave('saved');
      } catch {
        setDraftSave('error');
      } finally {
        autosaveBusyRef.current = false;
        if (autosavePendingRef.current) { autosavePendingRef.current = false; setAutosaveTick((t) => t + 1); }
      }
    })();
    autosavePromiseRef.current = run;
    await run;
  };
  const saveDraftRef = useRef(saveDraftNow);
  useEffect(() => { saveDraftRef.current = saveDraftNow; });

  // Enregistrement 1,5 s après la dernière modification. Le premier passage
  // relève l'état de départ (formulaire vide ou brouillon chargé) : ouvrir
  // puis quitter n'enregistre rien.
  useEffect(() => {
    if (loadingExisting) return;
    if (lastSavedSigRef.current === null) { lastSavedSigRef.current = draftSig; return; }
    if (!shouldAutosave({ signature: draftSig, lastSavedSignature: lastSavedSigRef.current, meaningful: draftMeaningful, allowed: autosaveAllowed })) return;
    const timer = window.setTimeout(() => { void saveDraftRef.current(); }, DRAFT_AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draftSig, draftMeaningful, autosaveAllowed, loadingExisting, autosaveTick]);

  // À la sortie : onglet masqué, page fermée, départ du formulaire.
  useEffect(() => {
    const flush = () => { void saveDraftRef.current(); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);

  const startNewProduct = async () => {
    await saveDraftRef.current();
    await autosavePromiseRef.current;
    autosaveStoppedRef.current = true;
    forgetDraftId(safeLocalStorage(), sellerSupabaseShopId);
    onRestart();
  };

  const handleSubmit = async (status: 'draft' | 'published') => {
    setLimitDraftOffer(false);
    if (videoJob) {
      setSubmitError('Vidéo en cours d’optimisation : patientez.');
      return;
    }
    const validationErrors = validate(status);
    if (Object.keys(validationErrors).length > 0) {
      // Shown right above the action buttons (via submitError) instead of
      // only inline next to each field — the field itself may be scrolled
      // out of view, which previously made a correctly-blocked submit look
      // like the button was simply unresponsive.
      if (validationErrors.gold) {
        setSubmitError(`${GOLD_JEWELRY_MESSAGE} ${GOLD_JEWELRY_HINT}`);
        return;
      }
      const missing = Object.keys(validationErrors).map((key) => VALIDATION_FIELD_LABELS[key] ?? key);
      setSubmitError(`À compléter pour publier : ${missing.join(', ')}.`);
      return;
    }
    if (status === 'draft' && !draftIdRef.current && !draftMeaningful) {
      setSubmitError('Brouillon vide : ajoutez au moins un nom, une photo, une description ou un prix.');
      return;
    }
    if (!sellerSupabaseShopId) {
      setSubmitError("Compte non relié à une boutique. Contactez EZIAL.");
      return;
    }
    setSubmitError('');
    setIsSaving(true);
    // Le brouillon automatique s'arrête pendant l'enregistrement manuel ; un
    // envoi automatique en cours est attendu pour ne jamais créer deux produits.
    autosaveStoppedRef.current = true;
    let submitted = false;
    // finally guarantees isSaving is always cleared — including on an
    // unexpected exception — so the button can never stay stuck on
    // "Enregistrement…" forever after a transient failure.
    try {
      await autosavePromiseRef.current;
      const existingProductId = draftIdRef.current;
      const submitImages = applyAttachedMedia(images, attachedMediaRef.current);
      const submitFirstImageKey = firstImageKeyOf(submitImages);
      // Position in the FULL media array, not just among new items — a
      // reordered or branding-replaced item can land anywhere relative to
      // already-persisted photos, so sort_order/is_primary must reflect its
      // real index, never an assumed "appended at the end" range.
      const newMediaWithPosition = submitImages
        .map((img, i) => (img.file ? { media: mediaToUpload(img), sortOrder: i, isPrimary: img.key === submitFirstImageKey } : null))
        .filter((x): x is { media: NewProductMedia; sortOrder: number; isPrimary: boolean } => Boolean(x));

      const promoPayload = {
        isPromo,
        promoPrice: isPromo ? (parseInt(promoPrice) || 0) : null,
        promoStart: isPromo && promoStart ? promoStart : null,
        promoEnd: isPromo && promoEnd ? promoEnd : null,
      };

      // null for every non-Tissus category — same pattern as promoPayload
      // above when isPromo is false.
      const fabricPayload = {
        fabricType: isTissus ? (fabricType || null) : null,
        saleMode: isTissus ? (saleMode || null) : null,
        availabilityStatus: isTissus ? (availabilityStatus || null) : null,
        quantityPrices: quantityPrices(),
        urgentOk, readyDays: parseInt(readyDays) || null, giftProductId: giftId || null,
      };

      if (existingProductId) {
        // === True edit: UPDATE the same products row — same id, same
        // reference, same shop_id, all three left untouched by the update
        // itself. Variants are replaced wholesale with the current set;
        // photo add/remove already happened immediately elsewhere.
        const updateResult = await updateProductInSupabase(existingProductId, {
          name: name.trim(),
          description: description.trim(),
          category: categoryId,
          subcategory: subId,
          basePrice: parseInt(price) || 0,
          status: SUPABASE_STATUS_FOR_FORM_STATUS[status],
          descriptiveAttributes: buildDescriptiveAttributes(),
          variants: buildVariantRows(),
          ...promoPayload,
          ...fabricPayload,
        });
        if (updateResult.error) {
          if (status === 'published' && isProductLimitError(updateResult.error)) { setSubmitError(PRODUCT_LIMIT_DRAFT_MESSAGE); setLimitDraftOffer(true); return; }
          setSubmitError(updateResult.error);
          return;
        }

        if (newMediaWithPosition.length > 0) {
          const imagesResult = await addProductMedia(existingProductId, newMediaWithPosition);
          if (imagesResult.error) {
            setSubmitError(imagesResult.error);
            return;
          }
        }
        const coloredResult = await persistPhotoColors(submitImages);
        if (coloredResult.error) {
          setSubmitError(coloredResult.error);
          return;
        }

        if (sellerShopIsOfficial && suppliersLoaded) {
          const supplierResult = await saveProductSupplierData(existingProductId, buildSupplierInput());
          if (supplierResult.error) {
            setSubmitError(supplierResult.error);
            return;
          }
        }
      } else {
        const supabaseResult = await createProductInSupabase({
          shopId: sellerSupabaseShopId,
          shopName: sellerShopName,
          name: name.trim(),
          description: description.trim(),
          category: categoryId,
          subcategory: subId,
          basePrice: parseInt(price) || 0,
          status: SUPABASE_STATUS_FOR_FORM_STATUS[status],
          descriptiveAttributes: buildDescriptiveAttributes(),
          variants: buildVariantRows(),
          images: newMediaWithPosition.map((x) => x.media),
          ...promoPayload,
          ...fabricPayload,
        });
        if ('error' in supabaseResult) {
          if (status === 'published' && isProductLimitError(supabaseResult.error)) { setSubmitError(PRODUCT_LIMIT_DRAFT_MESSAGE); setLimitDraftOffer(true); return; }
          setSubmitError(supabaseResult.error);
          return;
        }

        if (sellerShopIsOfficial && suppliersLoaded) {
          const supplierResult = await saveProductSupplierData(supabaseResult.productId, buildSupplierInput());
          if (supplierResult.error) {
            setSubmitError(supplierResult.error);
            return;
          }
        }
      }

      // Enregistré par le vendeur : « Ajouter un produit » repartira d'un formulaire vierge.
      submitted = true;
      if (existingProductId) forgetDraftId(safeLocalStorage(), sellerSupabaseShopId, existingProductId);
      navigate('/seller/produits');
    } finally {
      // Échec (quota, réseau…) : le brouillon automatique reprend.
      if (!submitted) autosaveStoppedRef.current = false;
      setIsSaving(false);
    }
  };

  // === Color swatch rendering ===

  // Couleur, teinte ou combinaison écrite par la vendeuse. Chacune est une variante
  // comme une pastille (même stock, même prix éventuel, mêmes photos du produit).
  const renderCustomColorCombos = (group: FilterGroup) => {
    const groupId = group.id;
    const selected = selections[groupId] ?? [];
    const customs = selected.filter((v) => !getColor(v));
    const texts = customColorTexts(categoryId, subId);
    const add = () => {
      // Nom déjà proposé (« rouge vif ») : on coche la pastille au lieu d'en créer une deuxième.
      const known = findSameName(group.options, customColorInput);
      if (known) {
        if (!selected.includes(known)) toggleMultiChoice(groupId, known);
        setCustomColorInput('');
        setCustomColorError('');
        return;
      }
      const { values, added } = addCustomColor(selected, customColorInput);
      if (!added) {
        setCustomColorError(customColorInput.trim() ? 'Déjà ajoutée ou invalide (40 caractères max).' : '');
        return;
      }
      setSelections((prev) => ({ ...prev, [groupId]: values }));
      setCustomColorInput('');
      setCustomColorError('');
    };
    return (
      <div className="mt-4 space-y-2">
        <p className="text-xs text-ink/55">{texts.label}</p>
        {customs.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {customs.map((v) => (
              <span key={v} className="inline-flex items-center gap-1.5 rounded-full border border-burgundy bg-burgundy/5 py-1 pl-3 pr-1.5 text-xs font-medium text-burgundy">
                {v}
                <button type="button" onClick={() => toggleMultiChoice(groupId, v)} aria-label={`Retirer ${v}`} className="rounded-full p-0.5 hover:bg-burgundy/10"><X size={12} /></button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            className="input-field min-w-0 flex-1 text-sm"
            placeholder={texts.placeholder}
            aria-label={texts.label}
            maxLength={CUSTOM_COLOR_MAX_LENGTH}
            value={customColorInput}
            onChange={(e) => { setCustomColorInput(e.target.value); setCustomColorError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            onBlur={add}
          />
          <button type="button" onClick={add} disabled={!customColorInput.trim()} className="inline-flex h-11 flex-shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-3 text-xs font-medium text-burgundy hover:border-burgundy/40 disabled:opacity-40">
            <Plus size={14} /> Ajouter
          </button>
        </div>
        {customColorError && <p className="text-xs text-burgundy">{customColorError}</p>}
      </div>
    );
  };

  const renderColorSwatches = (group: FilterGroup) => {
    const selected = selections[group.id] ?? [];
    const showAll = showAllColors[group.id] ?? false;
    // Une couleur déjà enregistrée sous un ancien nom (ex. « Kaki », devenu
    // « Vert kaki ») reste affichée et sélectionnée : son stock est conservé.
    const legacySelected = selected.filter((name) => !group.options.includes(name) && getColor(name));
    const availableColors = [...legacySelected, ...group.options]
      .map((name) => getColor(name))
      .filter((c): c is NonNullable<typeof c> => c !== undefined);
    const visible = showAll ? availableColors : availableColors.slice(0, COLOR_PREVIEW_COUNT);

    return (
      <div>
        <div className="flex flex-wrap gap-2.5">
          {visible.map((color) => {
            const isSelected = selected.includes(color.name);
            return (
              <button
                key={color.name}
                type="button"
                onClick={() => toggleMultiChoice(group.id, color.name)}
                className="flex flex-col items-center gap-1.5 group"
              >
                <span
                  className={`h-10 w-10 rounded-full transition-all ${isSelected ? 'ring-2 ring-burgundy ring-offset-2' : 'ring-1 ring-line group-hover:ring-ink/20'} ${color.light ? 'border border-line' : ''}`}
                  style={color.multi
                    ? { background: 'conic-gradient(from 0deg, #e0507a, #f4d03f, #2b6cb0, #1c8a5b, #e0507a)' }
                    : { backgroundColor: color.hex }}
                />
                <span className={`text-[11px] ${isSelected ? 'font-medium text-burgundy' : 'text-ink/55'}`}>{color.name}</span>
              </button>
            );
          })}
        </div>
        {!showAll && availableColors.length > COLOR_PREVIEW_COUNT && (
          <button
            type="button"
            onClick={() => setShowAllColors((prev) => ({ ...prev, [group.id]: true }))}
            className="mt-3 flex items-center gap-1 text-xs font-medium text-burgundy hover:underline"
          >
            Plus de couleurs <ChevronDown size={13} />
          </button>
        )}
        {group.id === 'couleur' && renderCustomColorCombos(group)}
      </div>
    );
  };

  // === Chip rendering for single/multiple choice ===

  // Motifs / imprimés : pastilles rondes avec aperçu (même composant que la
  // fiche produit), noms choisis affichés, état sélectionné bien visible.
  const renderPatternSwatches = (group: FilterGroup) => {
    const selected = selections[group.id] ?? [];
    // Motif déjà enregistré sous un nom hors liste : reste visible et sélectionné.
    const all = [...selected.filter((v) => !group.options.includes(v)), ...group.options];
    return (
      <div className="space-y-3">
        <p className="text-xs" aria-live="polite">
          <span className="text-ink/55">Choisi : </span>
          <span className={selected.length > 0 ? 'font-medium text-ink' : 'text-ink/45'}>{selected.length > 0 ? selected.join(', ') : 'aucun'}</span>
        </p>
        <div className="flex flex-wrap gap-x-3 gap-y-3">
          {all.map((opt) => {
            const isSelected = selected.includes(opt);
            return (
              <div key={opt} className="flex w-16 flex-col items-center gap-1.5">
                <PatternSwatch name={opt} selected={isSelected} onClick={() => toggleMultiChoice(group.id, opt)} />
                <span className={`text-center text-[11px] leading-tight ${isSelected ? 'font-medium text-burgundy' : 'text-ink/55'}`}>{opt}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Vêtements : les tailles sont présentées par système (lettres, EU / Turquie,
  // jeans, combinées, unique, perso) pour ne pas afficher des dizaines de
  // boutons à la fois. Le vendeur coche seulement les tailles disponibles ;
  // elles sont enregistrées telles quelles, sans conversion.
  const isClothingSizeGroup = (group: FilterGroup) => group.id === 'taille' && group.options.includes('2XL') && group.options.includes('24');

  const setSizes = (next: string[]) => setSelections((prev) => ({ ...prev, taille: sortSizes([...new Set(next)]) }));

  const renderSizePicker = (group: FilterGroup) => {
    const selected = selections[group.id] ?? [];
    // « Autres formats » : format des tailles déjà choisies s'il y en a, sinon EU / Turquie.
    const firstOther = sortSizes(selected).map(sizeSystemOf).find((id) => OTHER_SIZE_SYSTEM_IDS.includes(id));
    const otherId = otherSizeSystem ?? firstOther ?? 'eu';
    const system = SIZE_SYSTEMS.find((s) => s.id === (sizeTab === 'lettres' ? 'lettres' : otherId));
    const addCustom = () => {
      const value = normalizeCustomSize(customSize);
      if (!value) return;
      if (!selected.includes(value)) setSizes([...selected, value]);
      setCustomSize('');
    };
    const otherCount = selected.filter((v) => OTHER_SIZE_SYSTEM_IDS.includes(sizeSystemOf(v))).length;
    const persoCount = selected.filter((v) => sizeSystemOf(v) === 'perso').length;
    const tabs: { id: 'lettres' | 'autres' | 'perso'; label: string; count: number }[] = [
      { id: 'lettres', label: 'Lettres', count: selected.filter((v) => sizeSystemOf(v) === 'lettres').length },
      { id: 'autres', label: 'Autres formats', count: otherCount },
      { id: 'perso', label: 'Personnalisée', count: persoCount },
    ];

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="Format des tailles">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={sizeTab === t.id}
              onClick={() => setSizeTab(t.id)}
              className={`min-h-[44px] rounded-lg border px-2 py-2 text-xs font-medium leading-tight transition-colors ${sizeTab === t.id ? 'border-burgundy bg-burgundy/10 text-burgundy' : 'border-line bg-white text-ink/65 hover:border-burgundy/40'}`}
            >
              {t.label}{t.count > 0 ? ` · ${t.count}` : ''}
            </button>
          ))}
        </div>

        {sizeTab === 'autres' && (
          <select
            className="input-field"
            aria-label="Autres formats de tailles"
            value={otherId}
            onChange={(e) => setOtherSizeSystem(e.target.value)}
          >
            {SIZE_SYSTEMS.filter((s) => OTHER_SIZE_SYSTEM_IDS.includes(s.id)).map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        )}

        {sizeTab === 'perso' ? (
          <div className="flex items-center gap-2">
            <input
              className="input-field flex-1"
              placeholder="Ex. 36 courte, Petite"
              maxLength={CUSTOM_SIZE_MAX_LENGTH}
              value={customSize}
              onChange={(e) => setCustomSize(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }}
            />
            <button
              type="button"
              onClick={addCustom}
              disabled={!normalizeCustomSize(customSize)}
              className="inline-flex h-11 items-center gap-1 rounded-lg border border-line bg-white px-3 text-sm font-medium text-burgundy disabled:opacity-40"
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} /> Ajouter
            </button>
          </div>
        ) : system && (
          <div className="flex flex-wrap gap-2">
            {system.sizes.map((opt) => (
              <SelectableChip
                key={opt}
                label={opt}
                selected={selected.includes(opt)}
                onClick={() => setSizes(selected.includes(opt) ? selected.filter((v) => v !== opt) : [...selected, opt])}
              />
            ))}
          </div>
        )}

        {selected.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-ink/50">Choisies :</span>
            {sortSizes(selected).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setSizes(selected.filter((x) => x !== v))}
                aria-label={`Retirer la taille ${v}`}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-burgundy px-2.5 py-1 text-xs font-medium text-white"
              >
                {v} <X className="h-3 w-3" strokeWidth={2} />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderChips = (group: FilterGroup, isSingle: boolean) => {
    const selected = selections[group.id] ?? [];

    return (
      <div className="flex flex-wrap gap-2">
        {group.options.map((opt) => (
          <SelectableChip
            key={opt}
            label={opt}
            selected={selected.includes(opt)}
            onClick={() => (isSingle ? toggleSingleChoice(group.id, opt) : toggleMultiChoice(group.id, opt))}
          />
        ))}
      </div>
    );
  };

  // Contenances et senteurs : valeurs proposées, plus celles que la vendeuse écrit.
  const renderFreeValues = (group: FilterGroup) => {
    const isVolume = group.id === 'volume';
    const selected = selections[group.id] ?? [];
    const input = freeInputs[group.id] ?? '';
    const shown = isVolume ? sortVolumes([...group.options, ...selected]) : selected;
    const add = () => {
      if (!input.trim()) return;
      // Plusieurs senteurs d'un coup, séparées par des virgules ou des lignes.
      const parts = isVolume ? [input] : input.split(/[,;\n]+/).filter((x) => x.trim());
      const clean = parts.map((x) => (isVolume ? normalizeVolume(x, measureUnit) : normalizeCustomColor(x)));
      if (clean.some((x) => x === null)) { setFreeError(isVolume ? 'Écrivez un nombre, par exemple 6.' : '40 caractères au plus par senteur.'); return; }
      setSelections((prev) => {
        const next = [...(prev[group.id] ?? [])];
        for (const v of clean as string[]) if (!findSameName(next, v)) next.push(v);
        return { ...prev, [group.id]: next };
      });
      setFreeInputs((prev) => ({ ...prev, [group.id]: '' }));
      setFreeError('');
    };
    return (
      <div className="space-y-3">
        {shown.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {shown.map((opt) => <SelectableChip key={opt} label={opt} selected={selected.includes(opt)} onClick={() => toggleMultiChoice(group.id, opt)} />)}
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            className="input-field min-w-0 flex-1 text-sm"
            inputMode={isVolume ? 'decimal' : undefined}
            aria-label={isVolume ? 'Autre contenance' : 'Ajouter une senteur'}
            placeholder={isVolume ? 'Autre, ex. 15' : 'Ex. Oud rose, Vanille, Musc blanc'}
            value={input}
            onChange={(e) => { setFreeInputs((prev) => ({ ...prev, [group.id]: e.target.value })); setFreeError(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            onBlur={isVolume ? undefined : add}
          />
          {isVolume && (
            <select className="input-field w-20 flex-shrink-0 text-sm" aria-label="Unité" value={measureUnit} onChange={(e) => setMeasureUnit(e.target.value as MeasureUnit)}>
              <option value="ml">ml</option>
              <option value="g">g</option>
            </select>
          )}
          <button type="button" onClick={add} disabled={!input.trim()} className="inline-flex h-11 flex-shrink-0 items-center gap-1 rounded-lg border border-line bg-white px-3 text-xs font-medium text-burgundy hover:border-burgundy/40 disabled:opacity-40">
            <Plus size={14} /> Ajouter
          </button>
        </div>
        {freeError && input.trim() && <p className="text-xs text-burgundy">{freeError}</p>}
        {!isVolume && selected.length === 0 && <p className="text-xs text-ink/50">Facultatif. La cliente choisira sa senteur.</p>}
      </div>
    );
  };

  // === Stock matrix rendering ===
  // Supports any number of active variant dimensions: 1 dimension renders a
  // flat list, 2+ dimensions group by one outer dimension (color first, if
  // present) and list the remaining dimensions' combination on each row.

  const renderStockMatrix = () => {
    if (combinations.length === 0) return null;

    if (stockDimensions.length === 1) {
      return (
        <div className="space-y-2.5">
          {combinations.map((combo) => (
            <div key={combo.key} className="flex items-center gap-3">
              <span className="flex-1 text-sm text-ink min-w-0">{combo.label}</span>
              {priceByOption && (
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <input
                    type="number"
                    className="input-field w-24 text-xs py-1.5"
                    placeholder="Prix"
                    value={comboData[combo.key]?.price ?? ''}
                    onChange={(e) => updateComboPrice(combo.key, parseInt(e.target.value) || 0)}
                    onWheel={blurOnWheel}
                  />
                  <span className="text-[11px] text-ink/40">FCFA</span>
                </div>
              )}
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <input
                  type="number"
                  className="input-field w-16 px-1 text-center text-sm py-1.5"
                  placeholder="0"
                  value={comboData[combo.key]?.stock ?? ''}
                  onChange={(e) => updateComboStock(combo.key, parseInt(e.target.value) || 0)}
                  onWheel={blurOnWheel}
                />
                <span className="text-[11px] text-ink/40">stock</span>
              </div>
            </div>
          ))}
        </div>
      );
    }

    // 2+ dimensions: group rows by one outer dimension (prefer color — the
    // merged "Couleur / Imprimé" one counts as color: a colour gets its
    // swatch, a print just its name).
    const colorIndex = stockDimensions.findIndex((d) => d.isColor);
    const outerIndex = colorIndex >= 0 ? colorIndex : 0;
    const outerDimension = stockDimensions[outerIndex];

    return (
      <div className="space-y-4">
        {outerDimension.values.map((outerVal) => {
          const rowsForOuter = combinations.filter((c) => c.parts[outerIndex] === outerVal);
          return (
            <div key={outerVal}>
              <p className="text-xs font-semibold text-ink mb-2 flex items-center gap-2">
                {outerDimension.isColor && (() => {
                  const c = getColor(outerVal);
                  return c ? <span className="h-3.5 w-3.5 rounded-full border border-line" style={c.multi ? { background: 'conic-gradient(from 0deg, #e0507a, #f4d03f, #2b6cb0, #1c8a5b, #e0507a)' } : { backgroundColor: c.hex }} /> : (selections.motif ?? []).includes(outerVal) ? <PatternSwatchPreview name={outerVal} className="h-3.5 w-3.5" /> : null;
                })()}
                {outerVal}
              </p>
              {/* Une valeur pour toute la ligne (ex. « 3 ml ») : évite de ressaisir chaque senteur ou taille. */}
              {rowsForOuter.length > 1 && (
                <div className="mb-2 ml-5 flex items-center gap-3 rounded-lg bg-cream/70 px-2.5 py-2 text-xs text-ink/60">
                  <span className="min-w-0 flex-1">Tout « {outerVal} »</span>
                  {priceByOption && (
                    <input
                      type="number"
                      className="input-field w-24 text-xs py-1.5"
                      placeholder="Prix"
                      aria-label={`Même prix pour tout « ${outerVal} »`}
                      value={rowsForOuter.every((c) => c.price === rowsForOuter[0].price) ? rowsForOuter[0].price || '' : ''}
                      onChange={(e) => { const n = Math.max(0, parseInt(e.target.value) || 0); setComboData((prev) => ({ ...prev, ...Object.fromEntries(rowsForOuter.map((c) => [c.key, { stock: prev[c.key]?.stock ?? 0, price: n }])) })); }}
                      onWheel={blurOnWheel}
                    />
                  )}
                  <input
                    type="number"
                    className="input-field w-16 px-1 text-center text-sm py-1.5"
                    placeholder="Stock"
                    aria-label={`Même stock pour tout « ${outerVal} »`}
                    value={rowsForOuter.every((c) => c.stock === rowsForOuter[0].stock) ? rowsForOuter[0].stock || '' : ''}
                    onChange={(e) => { const n = Math.max(0, parseInt(e.target.value) || 0); setComboData((prev) => ({ ...prev, ...Object.fromEntries(rowsForOuter.map((c) => [c.key, { price: prev[c.key]?.price ?? c.price, stock: n }])) })); }}
                    onWheel={blurOnWheel}
                  />
                </div>
              )}
              <div className="space-y-2 ml-5">
                {rowsForOuter.map((combo) => {
                  const innerLabel = combo.parts.filter((_, i) => i !== outerIndex).join(' / ');
                  return (
                    <div key={combo.key} className="flex items-center gap-3">
                      <span className="flex-1 text-sm text-ink/70 min-w-0">{innerLabel}</span>
                      {priceByOption && (
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          <input
                            type="number"
                            className="input-field w-24 text-xs py-1.5"
                            placeholder="Prix"
                            value={comboData[combo.key]?.price ?? ''}
                            onChange={(e) => updateComboPrice(combo.key, parseInt(e.target.value) || 0)}
                            onWheel={blurOnWheel}
                          />
                          <span className="text-[11px] text-ink/40">FCFA</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <input
                          type="number"
                          className="input-field w-16 px-1 text-center text-sm py-1.5"
                          placeholder="0"
                          value={comboData[combo.key]?.stock ?? ''}
                          onChange={(e) => updateComboStock(combo.key, parseInt(e.target.value) || 0)}
                          onWheel={blurOnWheel}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const nameExample = (subId && examplesBySubcategory[`${categoryId}/${subId}`]?.name) || (categoryId && examplesByCategory[categoryId]?.name) || 'Ex. Nom du produit';
  const descriptionExample = (subId && examplesBySubcategory[`${categoryId}/${subId}`]?.description) || (categoryId && examplesByCategory[categoryId]?.description) || 'Ex. Matière, usage, points forts…';

  if (loadProductId && loadingExisting) {
    return (
      <div className="space-y-5">
        <div className="card p-10 text-center text-sm text-ink/50">Chargement…</div>
      </div>
    );
  }

  if (isEditing && loadError) {
    return (
      <div className="space-y-5">
        <div className="card p-10 text-center text-sm text-burgundy">{loadError}</div>
      </div>
    );
  }

  // In edit mode, an already-published (active) product keeps "Publier" as
  // a confusing label for a save that isn't really publishing anything new
  // — "Enregistrer les modifications" better matches what's happening.
  const primaryLabel = isSaving ? 'Enregistrement…' : (isEditing && existingStatus === 'active') ? 'Enregistrer' : 'Publier';

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 flex-wrap">
        <h1 className="font-display text-2xl font-semibold text-ink">{isEditing ? 'Modifier le produit' : 'Ajouter un produit'}</h1>
        {isEditing && existingReference && <span className="rounded-full bg-cream px-2.5 py-1 text-xs font-mono font-medium text-ink/60">Réf. {existingReference}</span>}
        {canAutosaveProduct(existingStatus) && draftSave !== 'idle' && (
          <span role="status" aria-live="polite" className={`ml-auto text-xs ${draftSave === 'error' ? 'text-burgundy' : 'text-ink/50'}`}>
            {draftSave === 'saved' && <Check size={12} className="mr-1 inline" aria-hidden="true" />}
            {draftStatusLabel(draftSave)}
          </span>
        )}
      </div>
      {!productId && resumeDraftId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-cream px-3.5 py-2.5 text-xs text-ink/70">
          <span>Brouillon repris là où vous l'aviez laissé.</span>
          <button type="button" onClick={() => void startNewProduct()} className="font-medium text-burgundy underline">Nouveau produit</button>
        </div>
      )}

      {latestModeration && <VendorNoticeBanner entry={latestModeration} />}

      {/* 1. Catégorie */}
      <div className="card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-ink">Catégorie</h2>
        <div>
          <label className="block text-xs font-medium text-ink/60 mb-1.5">Choisir une catégorie</label>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <SelectableChip key={c.id} label={c.label} selected={categoryId === c.id} onClick={() => handleCategoryChange(c.id)} />
            ))}
          </div>
          {errors.category && <p className="mt-1 text-xs text-burgundy">{errors.category}</p>}
        </div>
        {/* Règle de l'or véritable : rappelée seulement quand le produit la viole (la base la vérifie aussi). */}
        {categoryId === 'bijoux' && errors.gold && (
          <div className="rounded-lg bg-burgundy/5 px-3.5 py-3 text-xs leading-relaxed text-burgundy" role="alert">
            <p className="font-semibold">{GOLD_JEWELRY_MESSAGE}</p>
            <p className="mt-0.5 opacity-90">{GOLD_JEWELRY_HINT}</p>
          </div>
        )}
        {selectedCategory && selectedCategory.subcategories.length > 0 && (
          <div>
            <label className="block text-xs font-medium text-ink/60 mb-1.5">Sous-catégorie</label>
            <div className="flex flex-wrap gap-2">
              {selectedCategory.subcategories.filter((s) => s.id !== 'baya' || waistSupported || subId === 'baya').map((s) => (
                <SelectableChip key={s.id} label={s.label} selected={subId === s.id} onClick={() => handleSubCategoryChange(s.id)} />
              ))}
            </div>
            {!subId && <p className="mt-1.5 text-xs text-ink/55">Choisissez-en une : vos clientes trouveront votre produit plus vite.{categoryId === 'parfums' ? ' Parfum mixte : « Parfums ».' : ''}</p>}
          </div>
        )}
      </div>

      {/* 1bis. Tissu — Tissus only. fabric_type/sale_mode are their own
          required fields/columns, never routed through the generic
          classificationGroups chip rendering (see computeOptionGroups'
          tissus exclusion above). */}
      {isTissus && (
        <div className="card p-5 space-y-5">
          <h2 className="text-sm font-semibold text-ink">Tissu</h2>
          <div>
            <label className="block text-xs font-medium text-ink/60 mb-1.5">Type de tissu</label>
            <select className="input-field" value={fabricType} onChange={(e) => setFabricType(e.target.value)}>
              <option value="">Sélectionner…</option>
              {fabricTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            {errors.fabricType && <p className="mt-1 text-xs text-burgundy">{errors.fabricType}</p>}
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-ink">Mode de vente</label>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">Unique</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {fabricSaleModes.map((m) => (
                <SelectableChip key={m} label={fabricSaleModeLabels[m]} selected={saleMode === m} onClick={() => setSaleMode(m)} />
              ))}
            </div>
            {errors.saleMode && <p className="mt-1 text-xs text-burgundy">{errors.saleMode}</p>}
          </div>
        </div>
      )}

      {/* 2. Type / caractéristiques — purely descriptive groups (style,
          type de vêtement, matière...), grouped with category/subcategory
          since they all together determine the product's classification.
          True variant dimensions (taille, couleur, motif, volume...) that
          generate stock combinations render later, next to Photos/Stock —
          see classificationGroups/variantGroups below. */}
      {(classificationGroups.length > 0 || showsNotes) && (
        <div className="card p-5 space-y-5">
          <h2 className="text-sm font-semibold text-ink">Type et caractéristiques</h2>

          {classificationGroups.map((group) => {
            const isSingle = SINGLE_CHOICE_IDS.has(group.id) && !isVetementsTypeGroup(categoryId, subId, group.id);
            const choiceLabel = isSingle ? 'Unique' : 'Multiple';

            return (
              <div key={group.id} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-ink">{group.label}</label>
                  <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${isSingle ? 'bg-blue-50 text-blue-600' : 'bg-burgundy/10 text-burgundy'}`}>
                    {choiceLabel}
                  </span>
                </div>
                {renderChips(group, isSingle)}
                {(selections[group.id] ?? []).includes(OTHER_OPTION) && (
                  <div>
                    <label htmlFor={`autre-${group.id}`} className="block text-xs font-medium text-ink/60 mb-1.5">Préciser (facultatif)</label>
                    <input
                      id={`autre-${group.id}`}
                      type="text"
                      className="input-field"
                      maxLength={OTHER_DETAIL_MAX_LENGTH}
                      placeholder={group.id === FASHION_ACCESSORY_GROUP_ID ? 'Ex. turban en wax' : 'Précision'}
                      value={otherDetails[group.id] ?? ''}
                      onChange={(e) => setOtherDetails((prev) => ({ ...prev, [group.id]: e.target.value }))}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {showsNotes && (
            <div className="space-y-2.5">
              <label className="text-sm font-medium text-ink">Notes</label>
              <input
                type="text"
                className="input-field"
                placeholder="Ex. caramel, vanille fouettée, cassonade"
                value={notesInput}
                onChange={(e) => setNotesInput(e.target.value)}
              />
              <p className="text-xs text-ink/45">Séparez par des virgules.</p>
            </div>
          )}
        </div>
      )}

      {/* 3. Nom + 4. Description */}
      <div className="card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-ink">Informations</h2>
        <div>
          <label className="block text-xs font-medium text-ink/60 mb-1.5">Nom du produit</label>
          <input className="input-field" placeholder={nameExample} value={name} onChange={(e) => setName(e.target.value)} />
          {errors.name && <p className="mt-1 text-xs text-burgundy">{errors.name}</p>}
        </div>
        <div>
          <label className="block text-xs font-medium text-ink/60 mb-1.5">Description</label>
          <textarea className="input-field" rows={5} placeholder={descriptionExample} value={description} onChange={(e) => setDescription(e.target.value)} />
          <p className="mt-1 text-xs text-ink/45">Retours à la ligne conservés.</p>
          {errors.description && <p className="mt-1 text-xs text-burgundy">{errors.description}</p>}
        </div>
        {sellerShopIsOfficial && suppliersLoaded && (() => {
          const salePrice = parseInt(price) || 0;
          const parsedCost = parseUnitCost(supplierCost).value;
          const margin = grossMargin(salePrice, parsedCost);
          const variantRows = costPerVariant || buildVariantRows().some((r) => r.price !== salePrice) ? buildVariantRows() : [];
          const canPerVariant = stockDimensions.length > 0 && variantRows.length > 0;
          return (
            <div className="space-y-3">
              <div>
                <label htmlFor="product-supplier" className="block text-xs font-medium text-ink/60 mb-1.5">Fournisseur</label>
                <select id="product-supplier" className="input-field" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">Aucun fournisseur</option>
                  {supplierChoices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {errors.supplier && <p className="mt-1 text-xs text-burgundy">{errors.supplier}</p>}
                <p className="mt-1 text-xs text-ink/45">Nom visible des clients ; le reste est privé.</p>
                {!newSupplierOpen ? (
                  <button type="button" className="mt-1 text-xs font-medium text-burgundy underline" onClick={() => setNewSupplierOpen(true)}>Nouveau fournisseur</button>
                ) : (
                  <div className="mt-2 rounded-xl bg-cream/60 p-3 space-y-2">
                    <input className="input-field" placeholder="Nom du fournisseur" maxLength={SUPPLIER_NAME_MAX_LENGTH} value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} />
                    {newSupplierError && <p className="text-xs text-burgundy">{newSupplierError}</p>}
                    <p className="text-xs text-ink/45">Nom seul (ni téléphone, ni e-mail, ni lien).</p>
                    <div className="flex gap-2">
                      <button type="button" className="btn-primary !px-4 !py-2" disabled={newSupplierBusy} onClick={() => void addNewSupplier()}>Créer</button>
                      <button type="button" className="btn-ghost" onClick={() => { setNewSupplierOpen(false); setNewSupplierError(''); }}>Annuler</button>
                    </div>
                  </div>
                )}
              </div>
              {supplierId && (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="product-supplier-cost" className="block text-xs font-medium text-ink/60 mb-1.5">Prix fournisseur (FCFA/unité)</label>
                    <input id="product-supplier-cost" className="input-field" inputMode="numeric" placeholder="Ex. 7500" value={supplierCost} onChange={(e) => setSupplierCost(e.target.value)} />
                    {errors.supplierCost && <p className="mt-1 text-xs text-burgundy">{errors.supplierCost}</p>}
                    {margin !== null && (
                      <p className={`mt-1 text-xs font-medium ${margin <= 0 ? 'text-red-700' : 'text-green-700'}`}>
                        Marge brute : {formatMargin(salePrice, parsedCost)}{margin <= 0 ? ' — vente à perte.' : ''}
                      </p>
                    )}
                  </div>
                  {canPerVariant && (
                    <div>
                      <label className="flex items-center gap-2 text-xs font-medium text-ink/70">
                        <input type="checkbox" className="h-4 w-4 accent-burgundy" checked={costPerVariant} onChange={(e) => setCostPerVariant(e.target.checked)} />
                        Prix fournisseur par variante
                      </label>
                      {costPerVariant && (
                        <div className="mt-2 space-y-2">
                          <p className="text-xs text-ink/45">Vide = prix fournisseur du produit.</p>
                          {variantRows.map((r) => {
                            const key = variantKey(r.attributes);
                            const own = parseUnitCost(variantCosts[key] ?? '').value;
                            const m = grossMargin(r.price, own ?? parsedCost);
                            return (
                              <div key={key} className="flex items-center gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-medium text-ink">{Object.values(r.attributes).join(' / ')}</p>
                                  <p className="text-xs text-ink/45">Vente {formatFcfa(r.price)}{m !== null && <span className={m <= 0 ? ' text-red-700' : ''}> · marge {formatFcfa(m)}</span>}</p>
                                </div>
                                <input className="input-field !w-32" inputMode="numeric" aria-label={`Prix fournisseur ${Object.values(r.attributes).join(' / ')}`} placeholder={parsedCost === null ? 'FCFA' : String(parsedCost)} value={variantCosts[key] ?? ''} onChange={(e) => setVariantCosts((prev) => ({ ...prev, [key]: e.target.value }))} />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* 4bis. Fait à la main — a product-wide characteristic, independent of
          category/subcategory/type: always shown, never gated behind a
          specific category like classificationGroups above. */}
      <div className="card p-5">
        <label className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsHandmade(!isHandmade)}
            className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors ${isHandmade ? 'bg-burgundy' : 'bg-ink/15'}`}
          >
            <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${isHandmade ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
          <span className="text-sm font-medium text-ink">Fait à la main</span>
        </label>
        <p className="mt-1.5 text-xs text-ink/45">Apparaît aussi dans « Made in Sénégal ».</p>
      </div>

      {/* 5. Photos & vidéo */}
      <div className="card p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-ink">Photos et vidéo</h2>
          <p className="mt-1 text-xs text-ink/45">
            Jusqu'à {MAX_PRODUCT_MEDIA_ITEMS} photos et {MAX_PRODUCT_VIDEOS} vidéo.
          </p>
        </div>

        {/* Each photo/video is a full card, not a small overlaid thumbnail —
            every action below is its own >=44x44px tap target with a
            visible label (touch has no hover, so a title-only tooltip is
            not enough on mobile/tablet). */}
        {images.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {images.map((img, i) => (
              <div key={img.key} className="rounded-xl border border-line bg-white p-3 space-y-2.5">
                <div className="flex items-center gap-3">
                  <div className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-lg bg-cream">
                    {img.kind === 'video' && img.coverUrl ? (
                      <img src={img.coverUrl} alt="Couverture de la vidéo" className="h-full w-full object-cover" />
                    ) : img.kind === 'video' ? (
                      <video src={withFirstFrame(img.previewUrl)} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                    ) : (
                      <img src={img.previewUrl} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-ink truncate">{img.kind === 'video' ? 'Vidéo' : `Photo ${i + 1}`}</p>
                    {img.key === firstImageKey && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-burgundy"><Star size={11} fill="currentColor" /> Principale</p>
                    )}
                    {photoColor(img, photoValues) && <p className="mt-0.5 truncate text-xs text-ink/60">{img.color}</p>}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {i > 0 && (
                    <button
                      type="button"
                      onClick={() => moveImage(img.key, -1)}
                      className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors"
                    >
                      <ArrowUp size={16} /> Avant
                    </button>
                  )}
                  {i < images.length - 1 && (
                    <button
                      type="button"
                      onClick={() => moveImage(img.key, 1)}
                      className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors"
                    >
                      <ArrowDown size={16} /> Après
                    </button>
                  )}
                  {img.kind === 'image' && img.key !== firstImageKey && (
                    <button
                      type="button"
                      onClick={() => setPrimaryImage(img.key)}
                      className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors"
                    >
                      <Star size={16} /> Principale
                    </button>
                  )}
                  {img.kind === 'image' && (
                    <>
                      <button
                        type="button"
                        onClick={() => openRecrop(img)}
                        disabled={recropLoading}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors disabled:opacity-50"
                      >
                        <Crop size={16} /> Recadrer
                      </button>
                      <label className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors">
                        <RefreshCw size={16} /> Remplacer
                        <input type="file" accept="image/*" className="hidden" onChange={(e) => { handleReplaceFile(img.key, e.target.files); e.target.value = ''; }} />
                      </label>
                      <button
                        type="button"
                        onClick={() => openBranding(img)}
                        disabled={brandingLoading}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-ink/60 hover:border-burgundy/30 hover:text-burgundy transition-colors disabled:opacity-50"
                      >
                        <Sparkles size={16} /> Logo
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => removeImage(img.key)}
                    className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-medium text-burgundy/70 hover:border-burgundy/40 hover:text-burgundy transition-colors"
                  >
                    <X size={16} /> Supprimer
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {imageActionError && <p className="text-xs text-burgundy">{imageActionError}</p>}
        {videoNotice && !videoJob && <p className="text-xs text-ink/70" role="status">{videoNotice}</p>}

        {videoJob && (
          <div className="rounded-xl border border-line bg-white p-3" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium text-ink">Optimisation… {Math.round(videoJob.progress * 100)} %</p>
              <button type="button" onClick={() => videoAbort.current?.abort()} className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-ink hover:bg-cream">Annuler</button>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-cream" aria-hidden="true">
              <div className="h-full rounded-full bg-burgundy transition-[width]" style={{ width: `${Math.round(videoJob.progress * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-xs text-ink/50">Gardez cette page ouverte.</p>
          </div>
        )}

        {longVideo && (
          <div className="rounded-xl border border-burgundy/30 bg-cream p-3" role="alert">
            <p className="text-sm text-ink">
              Vidéo de {Math.ceil(longVideo.durationSec)} s : maximum {MAX_VIDEO_SECONDS} s.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => { const f = longVideo.file; setLongVideo(null); void optimizeAndAddVideo(f, true); }} className="rounded-full bg-burgundy px-3 py-1.5 text-xs font-semibold text-cream hover:bg-burgundy-ruby">
                Couper à {MAX_VIDEO_SECONDS} s
              </button>
              <button type="button" onClick={() => setLongVideo(null)} className="rounded-full border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-white">Autre vidéo</button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-line cursor-pointer hover:border-burgundy/30 transition-colors py-6">
            <Camera size={22} className="text-ink/30" />
            <span className="mt-2 text-sm font-medium text-ink/60">Ajouter des photos</span>
            <span className="mt-0.5 text-xs text-ink/35">{images.length}/{MAX_PRODUCT_MEDIA_ITEMS} médias</span>
            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { handleAddFiles(e.target.files); e.target.value = ''; }} />
          </label>
          <label className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-line py-6 transition-colors ${videoCount >= MAX_PRODUCT_VIDEOS || videoJob ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer hover:border-burgundy/30'}`}>
            <Video size={22} className="text-ink/30" />
            <span className="mt-2 text-sm font-medium text-ink/60">Ajouter une vidéo</span>
            <span className="mt-0.5 text-xs text-ink/35">{MAX_VIDEO_SECONDS} s max</span>
            <input type="file" accept={VIDEO_INPUT_ACCEPT} disabled={videoCount >= MAX_PRODUCT_VIDEOS || Boolean(videoJob)} className="hidden" onChange={(e) => { void handleAddVideo(e.target.files); e.target.value = ''; }} />
          </label>
        </div>

        {errors.images && <p className="text-xs text-burgundy">{errors.images}</p>}
        {images.length === 0 && (
          <div className="flex h-20 items-center justify-center rounded-lg border-2 border-dashed border-line">
            <p className="text-xs text-ink/35 flex items-center gap-1.5"><Package size={14} /> Au moins une photo</p>
          </div>
        )}
      </div>

      {pendingCropFiles[0] && (
        <ImageCropModal file={pendingCropFiles[0]} onCancel={handleCropCancel} onConfirm={handleCropConfirm} />
      )}
      {brandingTargetKey && brandingBaseFile && (
        <LogoOverlayModal baseFile={brandingBaseFile} onCancel={() => { setBrandingTargetKey(null); setBrandingBaseFile(null); }} onConfirm={handleBrandingConfirm} />
      )}
      {recropTargetKey && recropSourceFile && (
        <ImageCropModal file={recropSourceFile} onCancel={handleRecropCancel} onConfirm={handleRecropConfirm} />
      )}

      {/* 6. Variantes/options — true variant dimensions only (taille,
          couleur, motif, volume...), the ones that generate stock
          combinations, positioned right before Prix/Stock which they
          directly drive. Purely descriptive groups (style, type...) render
          earlier, right under Catégorie — see classificationGroups above. */}
      {variantGroups.length > 0 && (
        <div className="card p-5 space-y-5">
          <h2 className="text-sm font-semibold text-ink">Options</h2>

          {variantGroups.map((group) => {
            const isColor = COLOR_GROUP_IDS.has(group.id);
            const isSingle = SINGLE_CHOICE_IDS.has(group.id) && !isVetementsTypeGroup(categoryId, subId, group.id);
            const choiceLabel = isSingle ? 'Unique' : 'Multiple';

            return (
              <div key={group.id} className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-ink">{group.id === 'volume' ? 'Volume ou poids' : group.label}</label>
                  <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${isSingle ? 'bg-blue-50 text-blue-600' : 'bg-burgundy/10 text-burgundy'}`}>
                    {choiceLabel}
                  </span>
                </div>
                {isColor
                  ? renderColorSwatches(group)
                  : group.id === 'motif'
                    ? renderPatternSwatches(group)
                    : group.id === 'volume' || group.id === 'senteur'
                    ? renderFreeValues(group)
                    : isClothingSizeGroup(group)
                      ? renderSizePicker(group)
                      : renderChips(group, isSingle)}
              </div>
            );
          })}

          <ColorPhotoLinker colors={photoValues} word={colorValues.length > 0 ? 'couleur' : 'senteur'} photos={images} onToggle={(key, color) => setImages((prev) => togglePhotoColor(prev, key, color))} />

          {colorPrintMerged && (
            <p className="rounded-lg bg-cream px-3 py-2.5 text-xs text-ink/60">
              Chaque imprimé a son stock.
            </p>
          )}
          {showsLegacyColorPrintNotice && (
            <div className="space-y-2 rounded-lg bg-cream px-3 py-2.5">
              <p className="text-xs text-ink/70">
                Ancien format : couleurs × imprimés (ex. Noir × Léopard). Stocks conservés.
              </p>
              <button
                type="button"
                onClick={() => setCrossColorPrint(false)}
                className="inline-flex h-11 items-center rounded-lg border border-line bg-white px-3 text-xs font-medium text-burgundy hover:border-burgundy/40 transition-colors"
              >
                Séparer couleurs et imprimés
              </button>
              <p className="text-[11px] text-ink/45">
                Saisissez ensuite le stock des nouvelles lignes dans « En stock ».
              </p>
            </div>
          )}
        </div>
      )}

      {/* 7. Prix de base */}
      <div className="card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-ink">Prix de base</h2>
        <div>
          <label className="block text-xs font-medium text-ink/60 mb-1.5">
            {isTissus && saleMode ? `Prix (FCFA/${fabricSaleModeUnit[saleMode]})` : 'Prix (FCFA)'}
          </label>
          <input className="input-field" type="number" value={price} onChange={(e) => setPrice(e.target.value)} onWheel={blurOnWheel} />
          {errors.price && <p className="mt-1 text-xs text-burgundy">{errors.price}</p>}
        </div>
        {/* "Le prix change selon les options" never applies to Tissus — no
            per-couleur/imprimé pricing allowed (every combination inherits
            this same base price, see buildVariantRows). */}
        {!isTissus && (
          <label className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setPriceByOption(!priceByOption)}
              className={`relative h-6 w-11 rounded-full transition-colors ${priceByOption ? 'bg-burgundy' : 'bg-ink/15'}`}
            >
              <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${priceByOption ? 'translate-x-5' : 'translate-x-0'}`} />
            </button>
            <span className="text-sm text-ink/70">Prix selon les options</span>
          </label>
        )}
      </div>

      {!isTissus && (
        <QuantityPriceEditor
          drafts={tierDrafts}
          onChange={setTierDrafts}
          values={tierOption?.values ?? []}
          problem={tierProblem}
          mixesScents={(selections.senteur ?? []).length > 1}
        />
      )}

      <ProductServiceEditor
        shopId={sellerSupabaseShopId ?? null} productId={existingProductId ?? null}
        urgentOk={urgentOk} onUrgentOk={setUrgentOk} readyDays={readyDays} onReadyDays={setReadyDays}
        giftId={giftId} onGift={setGiftId} error={errors.urgentOk}
      />

      {/* 6bis. Promotion */}
      <div className="card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Promotion</h2>
          <button
            type="button"
            onClick={() => setIsPromo(!isPromo)}
            className={`relative h-6 w-11 rounded-full transition-colors ${isPromo ? 'bg-burgundy' : 'bg-ink/15'}`}
          >
            <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${isPromo ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
        {isPromo && (
          <div className="space-y-4 fade-in">
            <div>
              <label className="block text-xs font-medium text-ink/60 mb-1.5">Prix promo (FCFA)</label>
              <input className="input-field" type="number" value={promoPrice} onChange={(e) => setPromoPrice(e.target.value)} onWheel={blurOnWheel} />
              {errors.promoPrice && <p className="mt-1 text-xs text-burgundy">{errors.promoPrice}</p>}
            </div>
            {(() => {
              const base = parseInt(price) || 0;
              const promo = parseInt(promoPrice) || 0;
              const disc = promo > 0 && promo < base ? discountPercent(promo, base) : 0;
              return disc ? (
                <p className="text-sm text-ink/70">
                  <span className="text-ink/40 line-through">{base.toLocaleString('fr-FR')} FCFA</span>{' '}
                  <span className="font-semibold text-ink">{promo.toLocaleString('fr-FR')} FCFA</span>{' '}
                  <span className="rounded-full bg-burgundy/8 px-2 py-0.5 text-xs font-semibold text-burgundy">-{disc}%</span>
                </p>
              ) : null;
            })()}
            {/* min-w-0 : sur iPhone, un champ date a une largeur minimale propre et débordait de la carte. */}
            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-medium text-ink/60 mb-1.5">Début (optionnel)</label>
                <input type="date" className="input-field min-w-0 max-w-full appearance-none" value={promoStart} onChange={(e) => setPromoStart(e.target.value)} />
              </div>
              <div className="min-w-0">
                <label className="block text-xs font-medium text-ink/60 mb-1.5">Fin (optionnel)</label>
                <input type="date" className="input-field min-w-0 max-w-full appearance-none" value={promoEnd} onChange={(e) => setPromoEnd(e.target.value)} />
                {errors.promoEnd && <p className="mt-1 text-xs text-burgundy">{errors.promoEnd}</p>}
              </div>
            </div>
            <p className="text-xs text-ink/40">Sans dates : toujours active.</p>
          </div>
        )}
      </div>

      {/* 8. Stock — Tissus replaces this whole card with Disponibilité (4
          statuses, no quantity table: see buildVariantRows for how each
          status maps to the real stock value written). */}
      {isTissus ? (
        <div className="card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-ink">Disponibilité</h2>
          <div className="flex flex-wrap gap-2">
            {fabricAvailabilityStatuses.filter((s) => s !== 'disponible' || availabilityStatus === 'disponible').map((s) => (
              <SelectableChip key={s} label={fabricAvailabilityLabels[s]} selected={availabilityStatus === s} onClick={() => setAvailabilityStatus(s)} />
            ))}
          </div>
          {errors.availabilityStatus && <p className="mt-1 text-xs text-burgundy">{errors.availabilityStatus}</p>}
          {saleMode === 'piece' && availabilityStatus === 'unique' && (
            <p className="text-xs text-ink/45">Une seule pièce : un deuxième achat sera bloqué.</p>
          )}
        </div>
      ) : (
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">En stock</h2>
            {combinations.length > 0 && <span className="text-xs text-ink/50">Total : <span className="font-semibold text-ink">{totalStock}</span></span>}
          </div>

          {/* Disponibilité : une ligne entière, visible directement, facile à toucher sur mobile. */}
 {showAvailabilityControl && (isSoldOut ? (
            <div className="space-y-2">
              <div role="status" className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-burgundy px-4 text-base font-semibold text-white">
                Épuisé
              </div>
              <button
                type="button"
                onClick={restock}
                className="flex min-h-[48px] w-full items-center justify-center rounded-xl border-2 border-burgundy bg-white px-4 text-base font-semibold text-burgundy active:bg-burgundy/5"
              >
                Remettre en stock
              </button>
              {!(stockBeforeSoldOut && (Object.values(stockBeforeSoldOut.combos).some((c) => c.stock > 0) || (parseInt(stockBeforeSoldOut.simple) || 0) > 0)) && (
                <p className="text-xs text-ink/50">Saisissez les quantités disponibles ci-dessous.</p>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={markSoldOut}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl border-2 border-burgundy bg-white px-4 text-base font-semibold text-burgundy active:bg-burgundy/5"
            >
              Marquer comme épuisé
            </button>
          ))}
          <div ref={stockSectionRef} className="space-y-4">

          {combinations.length > 0 ? (
            <>
              {priceByOption && (
                <div className="flex items-center gap-4 text-[11px] text-ink/40 border-b border-line pb-2">
                  <span className="w-24">Prix (FCFA)</span>
                  <span>Stock</span>
                </div>
              )}
              {renderStockMatrix()}
            </>
          ) : (
            <div className="flex items-center gap-3">
              <label className="text-sm text-ink/60 flex-1">Quantité</label>
              <input
                type="number"
                min="0"
                className="input-field w-24 text-center"
                placeholder="0"
                value={simpleStock}
                onChange={(e) => setSimpleStock(e.target.value)}
                onWheel={blurOnWheel}
              />
            </div>
          )}
          </div>
        </div>
      )}

      {!sellerSupabaseShopId && (
        <p className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">
          Compte non relié à une boutique : contactez EZIAL avant de publier.
        </p>
      )}
      {submitError && (
        <div className="rounded-lg bg-burgundy/5 px-4 py-3 text-sm text-burgundy">
          <p>{submitError}</p>
          {limitDraftOffer && (
            <button type="button" onClick={() => handleSubmit('draft')} disabled={isSaving} className="btn-primary mt-2">Enregistrer en brouillon</button>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex gap-3">
        <button onClick={() => handleSubmit('draft')} disabled={isSaving} className="btn-outline flex-1">{isSaving ? 'Enregistrement…' : 'Enregistrer en brouillon'}</button>
        <button onClick={() => handleSubmit('published')} disabled={isSaving} className="btn-primary flex-1">{primaryLabel}</button>
      </div>
    </div>
  );
}

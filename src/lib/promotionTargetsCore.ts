// Cibles d'un code promo : « tout est coché par défaut », on décoche ce qu'on exclut.
// Côté serveur, l'absence de cible = tout le catalogue, et les cibles de types différents se combinent par « OU »
// (promotion_line_matches). On enregistre donc « tout coché » comme « aucune cible » pour ce type : cocher toutes les
// boutiques revient à ne pas restreindre les boutiques, et seules les catégories décochées/cochées restreignent.

export interface TargetRef { type: 'shop' | 'category' | 'subcategory' | 'product'; ref: string }

export interface TargetSelection {
  /** Toutes les boutiques cochées (état par défaut, indépendant de la liste chargée). */
  shopsAll: boolean;
  shopIds: string[];
  /** Toutes les catégories cochées (état par défaut). */
  categoriesAll: boolean;
  categoryIds: string[];
  subcategoryRefs: string[];
}

/** Sélection affichée pour une campagne : un type sans cible est entièrement coché. */
export function selectionFromTargets(targets: readonly TargetRef[]): TargetSelection {
  const shopIds = targets.filter((t) => t.type === 'shop').map((t) => t.ref);
  const categoryIds = targets.filter((t) => t.type === 'category').map((t) => t.ref);
  const subcategoryRefs = targets.filter((t) => t.type === 'subcategory').map((t) => t.ref);
  return {
    shopsAll: shopIds.length === 0,
    shopIds,
    categoriesAll: categoryIds.length === 0 && subcategoryRefs.length === 0,
    categoryIds,
    subcategoryRefs,
  };
}

export function isShopSelected(sel: TargetSelection, id: string): boolean {
  return sel.shopsAll || sel.shopIds.includes(id);
}
export function isCategorySelected(sel: TargetSelection, id: string): boolean {
  return sel.categoriesAll || sel.categoryIds.includes(id);
}

export function toggleShop(sel: TargetSelection, id: string, allShopIds: readonly string[]): TargetSelection {
  if (sel.shopsAll) return { ...sel, shopsAll: false, shopIds: allShopIds.filter((x) => x !== id) };
  const on = sel.shopIds.includes(id);
  return { ...sel, shopIds: on ? sel.shopIds.filter((x) => x !== id) : [...sel.shopIds, id] };
}

export function toggleCategory(sel: TargetSelection, id: string, allCategoryIds: readonly string[]): TargetSelection {
  const dropSubs = (refs: string[]) => refs.filter((r) => !r.startsWith(`${id}/`));
  if (sel.categoriesAll) return { ...sel, categoriesAll: false, categoryIds: allCategoryIds.filter((x) => x !== id), subcategoryRefs: [] };
  const on = sel.categoryIds.includes(id);
  // Catégorie entière cochée : ses sous-catégories deviennent inutiles.
  return { ...sel, categoryIds: on ? sel.categoryIds.filter((x) => x !== id) : [...sel.categoryIds, id], subcategoryRefs: on ? sel.subcategoryRefs : dropSubs(sel.subcategoryRefs) };
}

export const selectAllShops = (sel: TargetSelection): TargetSelection => ({ ...sel, shopsAll: true, shopIds: [] });
export const clearShops = (sel: TargetSelection): TargetSelection => ({ ...sel, shopsAll: false, shopIds: [] });
export const selectAllCategories = (sel: TargetSelection): TargetSelection => ({ ...sel, categoriesAll: true, categoryIds: [], subcategoryRefs: [] });
export const clearCategories = (sel: TargetSelection): TargetSelection => ({ ...sel, categoriesAll: false, categoryIds: [], subcategoryRefs: [] });

/** Cibles à enregistrer : « tout coché » (ou rien de coché) = pas de restriction pour ce type. */
export function buildTargets(sel: TargetSelection, allShopIds: readonly string[], allCategoryIds: readonly string[], productIds: readonly string[]): TargetRef[] {
  const shopsAllChecked = sel.shopsAll || (allShopIds.length > 0 && allShopIds.every((id) => sel.shopIds.includes(id)));
  const catsAllChecked = sel.categoriesAll || (allCategoryIds.length > 0 && allCategoryIds.every((id) => sel.categoryIds.includes(id)));
  const out: TargetRef[] = [];
  if (!shopsAllChecked) out.push(...sel.shopIds.map((ref) => ({ type: 'shop' as const, ref })));
  if (!catsAllChecked) {
    out.push(...sel.categoryIds.map((ref) => ({ type: 'category' as const, ref })));
    out.push(...sel.subcategoryRefs.map((ref) => ({ type: 'subcategory' as const, ref })));
  }
  out.push(...productIds.map((ref) => ({ type: 'product' as const, ref })));
  return out;
}

/** Rien de coché nulle part (ni boutique, ni catégorie, ni produit) : la campagne ne vise rien. */
export function hasNoTarget(sel: TargetSelection, productCount: number): boolean {
  const shops = sel.shopsAll || sel.shopIds.length > 0;
  const cats = sel.categoriesAll || sel.categoryIds.length > 0 || sel.subcategoryRefs.length > 0;
  return !shops && !cats && productCount === 0;
}

/** Tout le catalogue : toutes les boutiques et toutes les catégories cochées, aucun produit isolé. */
export function isWholeCatalog(sel: TargetSelection, productCount: number): boolean {
  return sel.shopsAll && sel.categoriesAll && productCount === 0;
}

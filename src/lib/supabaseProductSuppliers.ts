import { supabase } from './supabaseClient';
import { isRpcMissing } from './supabaseFeatureDetect';
import { supplierNameError, normalizeSupplierName } from './supplierName';

// Fournisseur d'un produit d'Ezial Boutique (docs/sql/fournisseurs-1-structure.sql). Réservé à la boutique officielle
// et à l'administration (la base refuse les autres). Le prix fournisseur et la marge ne sont jamais lus côté client.

export interface SupplierChoice { id: string; name: string }
export interface ProductVariantCost { variantId: string; attributes: Record<string, string>; price: number; cost: number | null }
export interface ProductSupplierCosts {
  supplierId: string | null;
  supplierName: string | null;
  salePrice: number;
  productCost: number | null;
  variants: ProductVariantCost[];
}

/** Clé stable d'une variante (indépendante de l'ordre des attributs), pour rapprocher la saisie et la base. */
export function variantKey(attributes: Record<string, string> | null | undefined): string {
  return JSON.stringify(Object.entries(attributes ?? {}).sort(([a], [b]) => a.localeCompare(b)));
}

function rpcError(error: { code?: string; message?: string }, fallback: string): string {
  if (isRpcMissing(error)) return 'La gestion des fournisseurs n’est pas encore installée en production.';
  if (error.code === '42501' || /Accès refusé/i.test(error.message ?? '')) return 'Le champ Fournisseur est réservé à Ezial Boutique.';
  return `${fallback}${error.message ? ` (${error.message})` : ''}`;
}

/** supported: false tant que la migration n'est pas en production (le champ texte historique n'existe plus : le champ est alors masqué). */
export async function fetchSupplierChoices(): Promise<{ supported: boolean; choices: SupplierChoice[]; error?: string }> {
  const { data, error } = await supabase.rpc('supplier_choices');
  if (error) {
    if (isRpcMissing(error)) return { supported: false, choices: [] };
    return { supported: true, choices: [], error: rpcError(error, 'Impossible de charger les fournisseurs.') };
  }
  return { supported: true, choices: ((data ?? []) as SupplierChoice[]).map((c) => ({ id: c.id, name: c.name })) };
}

/** Création rapide (nom seulement, sans doublon : un nom existant renvoie la fiche existante). */
export async function createSupplierStub(name: string): Promise<{ id?: string; error?: string }> {
  const clean = normalizeSupplierName(name);
  if (!clean) return { error: 'Indiquez le nom du fournisseur.' };
  const nameError = supplierNameError(clean);
  if (nameError) return { error: nameError };
  const { data, error } = await supabase.rpc('create_supplier_stub', { p_name: clean });
  if (error) return { error: rpcError(error, 'Impossible de créer le fournisseur.') };
  return { id: data as string };
}

export async function fetchProductSupplierCosts(productId: string): Promise<ProductSupplierCosts | null> {
  const { data, error } = await supabase.rpc('get_product_supplier_costs', { p_product_id: productId });
  if (error || !data) return null;
  const d = data as Record<string, unknown>;
  const cost = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
  return {
    supplierId: (d.supplierId as string | null) ?? null,
    supplierName: (d.supplierName as string | null) ?? null,
    salePrice: Number(d.salePrice ?? 0),
    productCost: cost(d.productCost),
    variants: ((d.variants ?? []) as Record<string, unknown>[]).map((v) => ({
      variantId: v.variantId as string,
      attributes: (v.attributes ?? {}) as Record<string, string>,
      price: Number(v.price ?? 0),
      cost: cost(v.cost),
    })),
  };
}

export interface ProductSupplierInput {
  supplierId: string | null;          // null = pas de fournisseur
  previousSupplierId: string | null;  // fournisseur déjà enregistré (pour détacher)
  productCost: number | null;
  /** clé de variante (variantKey) → prix ; null = hérite du prix du produit. Vide = pas de prix par variante. */
  variantCosts: Record<string, number | null>;
}

/** Enregistre fournisseur, prix du produit, puis prix par variante (après la création / mise à jour du produit). */
export async function saveProductSupplierData(productId: string, input: ProductSupplierInput): Promise<{ error?: string }> {
  if (!input.supplierId) {
    if (!input.previousSupplierId) return {};
    const { error } = await supabase.rpc('set_product_supplier', { p_product_id: productId, p_supplier_id: null });
    return error ? { error: rpcError(error, 'Impossible de retirer le fournisseur.') } : {};
  }
  const link = await supabase.rpc('set_product_supplier', { p_product_id: productId, p_supplier_id: input.supplierId });
  if (link.error) return { error: rpcError(link.error, 'Impossible d’enregistrer le fournisseur.') };

  const base = await supabase.rpc('set_product_supplier_cost', { p_product_id: productId, p_variant_id: null, p_unit_cost: input.productCost });
  if (base.error) return { error: rpcError(base.error, 'Impossible d’enregistrer le prix fournisseur.') };

  // Les variantes de la base (identifiants réels) sont relues après l'enregistrement du produit.
  const current = await fetchProductSupplierCosts(productId);
  if (!current) return { error: 'Prix fournisseur par variante : relecture impossible, réessayez.' };
  for (const v of current.variants) {
    const wanted = input.variantCosts[variantKey(v.attributes)] ?? null;
    if (wanted === v.cost) continue;
    const { error } = await supabase.rpc('set_product_supplier_cost', { p_product_id: productId, p_variant_id: v.variantId, p_unit_cost: wanted });
    if (error) return { error: rpcError(error, 'Impossible d’enregistrer le prix fournisseur d’une variante.') };
  }
  return {};
}

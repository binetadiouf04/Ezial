import { supabase } from './supabaseClient';
import type { InventoryRow } from '@/shared/inventoryCore.js';

// Inventaire Ezial Boutique (docs/sql/inventaire-ezial-boutique.sql) : lu directement en base à chaque ouverture,
// réservé aux administrateurs (contrôlé par la base).

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function errorText(error: { code?: string; message?: string }, fallback: string): string {
  return error.code === 'P0001' && error.message ? error.message : fallback;
}

export async function fetchInventory(): Promise<{ rows: InventoryRow[]; error?: string }> {
  const { data, error } = await supabase.rpc('admin_inventory');
  if (error) return { rows: [], error: errorText(error, 'Impossible de charger l’inventaire. Réessayez dans un instant.') };
  const list = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return {
    rows: list.map((r) => ({
      id: String(r.id),
      reference: (r.reference as string | null) ?? null,
      name: String(r.name ?? ''),
      category: String(r.category ?? ''),
      status: String(r.status ?? ''),
      basePrice: num(r.basePrice) ?? 0,
      promoPrice: num(r.promoPrice),
      promoState: (['active', 'scheduled', 'ended'].includes(String(r.promoState)) ? r.promoState : 'none') as InventoryRow['promoState'],
      promoStart: (r.promoStart as string | null) ?? null,
      promoEnd: (r.promoEnd as string | null) ?? null,
      supplier: (r.supplier as string | null) ?? null,
      supplierCost: num(r.supplierCost),
      ownCost: num(r.ownCost),
      stock: num(r.stock) ?? 0,
      sold: num(r.sold) ?? 0,
    })),
  };
}

export async function savePurchaseCost(productId: string, unitCost: number | null): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_purchase_cost', { p_product_id: productId, p_unit_cost: unitCost });
  return error ? { error: errorText(error, 'Enregistrement impossible. Réessayez dans un instant.') } : {};
}

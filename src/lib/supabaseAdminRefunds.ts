import { supabase } from './supabaseClient';

// Statistiques d'annulation par boutique. La file de remboursements est dans supabaseAdminCustomerRefunds.ts.

export interface ShopCancellationStats { last30Days: number; total: number; lastCancelledAt: string | null }

/** Annulations par boutique (vendeur) : 30 derniers jours et total. Fonction absente ou erreur : null (rien n'est affiché). */
export async function fetchShopCancellationStats(): Promise<Map<string, ShopCancellationStats> | null> {
  const { data, error } = await supabase.rpc('admin_shop_cancellation_stats');
  if (error || !data) return null;
  const map = new Map<string, ShopCancellationStats>();
  for (const r of data as { shop_id: string; last_30_days: number; total: number; last_cancelled_at: string | null }[]) {
    map.set(r.shop_id, { last30Days: r.last_30_days, total: r.total, lastCancelledAt: r.last_cancelled_at });
  }
  return map;
}

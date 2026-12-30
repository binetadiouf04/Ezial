import { supabase } from './supabaseClient';
import type { OrderShopMoney, SupplierShare } from './moneySplitCore';

/** Ezial Boutique, propriétaire seulement (vérifié par la base) : ce qui revient aux fournisseurs. Vide pour toute autre boutique. */
export async function fetchOfficialSupplierShares(): Promise<SupplierShare[]> {
  const { data, error } = await supabase.rpc('official_shop_supplier_shares');
  if (error || !Array.isArray(data)) return [];
  return (data as Record<string, unknown>[]).map((r) => ({
    orderId: String(r.order_id), supplierName: String(r.supplier_name ?? 'Fournisseur'), amount: Number(r.amount) || 0, paid: r.paid === true, costMissing: r.cost_missing === true,
  }));
}

/** Ezial Boutique, propriétaire seulement : codes et offres payés par Ezial, par commande. */
export async function fetchOfficialPromoCosts(): Promise<Map<string, number>> {
  const { data, error } = await supabase.rpc('official_shop_promo_costs');
  if (error || !Array.isArray(data)) return new Map();
  return new Map((data as Record<string, unknown>[]).map((r) => [String(r.order_id), Number(r.amount) || 0]));
}

/** Une commande vue par l'administration (lecture réservée aux administrateurs par la RLS) ; null si la lecture échoue. */
export async function fetchOrderMoney(orderId: string): Promise<{ shops: OrderShopMoney[]; suppliers: SupplierShare[]; promoCost: number } | null> {
  const [shopsRes, linesRes, payoutsRes, orderRes] = await Promise.all([
    supabase.from('order_shops').select('subtotal, commission_amount, status, shops(name, is_official)').eq('order_id', orderId),
    supabase.from('order_supplier_lines').select('supplier_id, supplier_name, line_cost, cost_missing').eq('order_id', orderId),
    supabase.from('supplier_payouts').select('supplier_id').eq('order_id', orderId).eq('status', 'paid'),
    supabase.from('orders').select('promo_discount').eq('id', orderId).maybeSingle(),
  ]);
  if (shopsRes.error || linesRes.error || payoutsRes.error) return null;
  const paid = new Set((payoutsRes.data ?? []).map((p) => p.supplier_id as string));
  return {
    promoCost: Number(orderRes.data?.promo_discount) || 0,
    shops: (shopsRes.data ?? []).filter((s) => s.status !== 'cancelled').map((s) => {
      const shop = (Array.isArray(s.shops) ? s.shops[0] : s.shops) as { name?: string; is_official?: boolean } | null;
      return { shopName: shop?.name ?? 'Boutique', official: shop?.is_official === true, subtotal: Number(s.subtotal) || 0, commission: Number(s.commission_amount) || 0 };
    }),
    suppliers: (linesRes.data ?? []).map((l) => ({
      orderId, supplierName: (l.supplier_name as string) ?? 'Fournisseur', amount: Number(l.line_cost) || 0, paid: paid.has(l.supplier_id as string), costMissing: l.cost_missing === true || l.line_cost === null,
    })),
  };
}

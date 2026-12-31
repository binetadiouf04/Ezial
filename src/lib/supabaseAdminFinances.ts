import { supabase } from './supabaseClient';
import { isDeletedShop } from './deletedShop';
import { countsAsSale, financeStatus, ledgerWithoutReturns, realSalesTotal, remainingDue, salesByShop, type SaleLedgerRow, type ShopFinanceStatus } from './adminFinancesCore';

// Real seller financial tracking, built on the pre-existing
// public.seller_transactions table (schema confirmed with the user before
// writing any of this: id/shop_id/order_id/type/gross_amount/
// commission_amount/net_amount/status/created_at, type in
// ('sale','commission','payout','refund','adjustment'), status in
// ('pending','available','paid','cancelled')).
//
// Ventes, commission et net viennent du registre des ventes (type « sale ») : une ligne n'y est écrite, côté serveur, qu'une fois
// la commande payée, avec la commission calculée au moment de la vente ; elle passe à « cancelled » si la vente est annulée.
// Rien n'est recalculé ici. Règles : adminFinancesCore.ts. Les versements passent uniquement par des fonctions serveur.

/** Commandes retournées (Admin > fiche commande). Lecture impossible : ensemble vide, l'écran garde ses montants. */
async function fetchReturnedOrderIds(): Promise<Set<string>> {
  const { data } = await supabase.rpc('admin_returned_orders');
  return new Set((data ?? []) as string[]);
}

export interface AdminShopFinanceSummary {
  shopId: string;
  shopName: string;
  logoUrl: string;
  sales: number;
  commission: number;
  netToSeller: number;
  alreadyPaid: number;
  remaining: number;
  status: ShopFinanceStatus;
}

export interface AdminFinanceOverview {
  totalSales: number;
  totalCommission: number;
  totalPaid: number;
  totalRemaining: number;
  shops: AdminShopFinanceSummary[];
}

export async function fetchAdminFinanceOverview(): Promise<AdminFinanceOverview> {
  const [{ data: shopRows }, { data: saleRows }, { data: payoutRows }, returned] = await Promise.all([
    supabase.from('shops').select('id, name, logo_url, status, is_official').order('name', { ascending: true }),
    supabase.from('seller_transactions').select('shop_id, order_id, gross_amount, commission_amount, net_amount, status').eq('type', 'sale'),
    supabase.from('seller_transactions').select('shop_id, net_amount').eq('type', 'payout').eq('status', 'paid'),
    fetchReturnedOrderIds(),
  ]);

  const ledger = (saleRows ?? []) as SaleLedgerRow[];
  const officialIds = new Set((shopRows ?? []).filter((s) => s.is_official === true).map((s) => s.id as string));
  const totals = salesByShop([...ledgerWithoutReturns(ledger.filter((r) => officialIds.has(r.shop_id)), returned, true), ...ledger.filter((r) => !officialIds.has(r.shop_id))]);

  const paidByShop = new Map<string, number>();
  for (const row of payoutRows ?? []) {
    const sid = row.shop_id as string;
    paidByShop.set(sid, (paidByShop.get(sid) ?? 0) + ((row.net_amount as number) ?? 0));
  }

  // Une boutique supprimée n'est listée que si elle a un historique de ventes
  // (l'argent éventuellement dû doit rester visible).
  const shops: AdminShopFinanceSummary[] = (shopRows ?? []).filter((s) => !isDeletedShop(s) || totals.has(s.id as string)).map((s) => {
    const { sales, commission, net: netToSeller } = totals.get(s.id as string) ?? { sales: 0, commission: 0, net: 0 };
    const isOfficial = s.is_official === true;
    const alreadyPaid = paidByShop.get(s.id as string) ?? 0;
    const remaining = remainingDue(netToSeller, alreadyPaid, isOfficial);
    return {
      shopId: s.id as string,
      shopName: (s.name as string) ?? '',
      logoUrl: (s.logo_url as string) ?? '',
      sales,
      commission,
      netToSeller,
      alreadyPaid,
      remaining,
      status: financeStatus(netToSeller, remaining, isOfficial),
    };
  });

  return {
    totalSales: realSalesTotal(ledger, returned),
    totalCommission: shops.reduce((sum, s) => sum + s.commission, 0),
    totalPaid: shops.reduce((sum, s) => sum + s.alreadyPaid, 0),
    totalRemaining: shops.reduce((sum, s) => sum + s.remaining, 0),
    shops,
  };
}

export interface FinanceHistoryEntry {
  id: string;
  date: string;
  kind: 'sale' | 'payout';
  orderNumber: string | null;
  grossAmount: number;
  commissionAmount: number;
  netAmount: number;
}

export interface AdminShopFinanceDetail {
  shopId: string;
  shopName: string;
  logoUrl: string;
  sales: number;
  commission: number;
  netToSeller: number;
  alreadyPaid: number;
  remaining: number;
  history: FinanceHistoryEntry[];
}

export async function fetchAdminShopFinanceDetail(shopId: string): Promise<AdminShopFinanceDetail | null> {
  const { data: shopRow, error } = await supabase.from('shops').select('id, name, logo_url, is_official').eq('id', shopId).maybeSingle();
  if (error || !shopRow) return null;

  const [{ data: ledgerRows }, { data: payoutRows }, returned] = await Promise.all([
    supabase.from('seller_transactions').select('id, order_id, gross_amount, commission_amount, net_amount, status, created_at').eq('shop_id', shopId).eq('type', 'sale'),
    supabase.from('seller_transactions').select('id, net_amount, status, created_at').eq('shop_id', shopId).eq('type', 'payout').order('created_at', { ascending: false }),
    fetchReturnedOrderIds(),
  ]);

  const saleRows = ledgerWithoutReturns(ledgerRows ?? [], returned, shopRow.is_official === true).filter((r) => countsAsSale({ status: r.status as string | null }));
  const orderIds = [...new Set(saleRows.map((r) => r.order_id as string).filter(Boolean))];
  const { data: orderRows } = orderIds.length > 0
    ? await supabase.from('orders').select('id, order_number, created_at').in('id', orderIds)
    : { data: [] };
  const orderById = new Map<string, { order_number: string; created_at: string }>(
    (orderRows ?? []).map((o) => [o.id as string, { order_number: o.order_number as string, created_at: o.created_at as string }]),
  );

  const saleEntries: FinanceHistoryEntry[] = saleRows.map((os) => {
    const gross = (os.gross_amount as number) ?? 0;
    const commission = (os.commission_amount as number) ?? 0;
    const order = orderById.get(os.order_id as string);
    return {
      id: `sale-${os.id}`,
      date: order?.created_at ?? (os.created_at as string) ?? '',
      kind: 'sale' as const,
      orderNumber: order?.order_number ?? null,
      grossAmount: gross,
      commissionAmount: commission,
      netAmount: (os.net_amount as number) ?? gross - commission,
    };
  });

  const paidPayouts = (payoutRows ?? []).filter((p) => p.status === 'paid');
  const payoutEntries: FinanceHistoryEntry[] = paidPayouts.map((p) => ({
    id: `payout-${p.id}`,
    date: (p.created_at as string) ?? '',
    kind: 'payout' as const,
    orderNumber: null,
    grossAmount: 0,
    commissionAmount: 0,
    netAmount: (p.net_amount as number) ?? 0,
  }));

  const history = [...saleEntries, ...payoutEntries].sort((a, b) => (a.date < b.date ? 1 : -1));

  const sales = saleEntries.reduce((sum, e) => sum + e.grossAmount, 0);
  const commission = saleEntries.reduce((sum, e) => sum + e.commissionAmount, 0);
  const netToSeller = saleEntries.reduce((sum, e) => sum + e.netAmount, 0);
  const alreadyPaid = payoutEntries.reduce((sum, e) => sum + e.netAmount, 0);
  const remaining = remainingDue(netToSeller, alreadyPaid, shopRow.is_official === true);

  return {
    shopId: shopRow.id as string,
    shopName: (shopRow.name as string) ?? '',
    logoUrl: (shopRow.logo_url as string) ?? '',
    sales,
    commission,
    netToSeller,
    alreadyPaid,
    remaining,
    history,
  };
}

export async function recordSellerPayout(shopId: string, amount: number): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('record_seller_payout', { p_shop_id: shopId, p_amount: amount });
  if (error) return { error: error.message };
  return {};
}

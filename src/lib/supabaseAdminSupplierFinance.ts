import { supabase } from './supabaseClient';
import { isModuleMissing } from './supabaseFeatureDetect';

// Suivi financier des commandes fournisseurs d'Ezial Boutique (RPC réservées aux administrateurs).
// Tous les montants sont en FCFA entiers ; rien n'est estimé. Les erreurs P0001 sont déjà en français.

export type FinanceEntryKind = 'payment_fee' | 'logistics_cost';

export interface SupplierFinanceTotals {
  orders: number;
  paidOrders: number;
  productRevenue: number;
  deliveryFeesBilled: number;
  purchaseCosts: number;
  supplierPaid: number;
  supplierRemaining: number;
  supplierPendingPayouts: number;
  paymentFeesEntered: number;
  logisticsCostsEntered: number;
  supplierRefunds: number;
  /** Primes données aux livreurs sur la période, déjà déduites de la marge nette. */
  driverBonuses: number;
  grossMargin: number;
  netMargin: number;
  ordersWithMissingCost: number;
  ordersWithoutLogisticsCost: number;
  ordersWithoutPaymentFee: number;
  netMarginIsPartial: boolean;
}

export interface SupplierFinanceOrder {
  order_id: string;
  order_number: string | null;
  created_at: string;
  paid: boolean;
  product_revenue: number;
  delivery_fee: number;
  purchase_cost: number;
  cost_missing: boolean;
  supplier_paid: number;
  supplier_due: number;
  payment_fees: number;
  logistics_costs: number;
  supplier_refunds: number;
}

export interface SupplierFinance { totals: SupplierFinanceTotals; orders: SupplierFinanceOrder[] }

export interface OrderFinanceEntry {
  id: string;
  order_id: string;
  kind: FinanceEntryKind;
  amount: number;
  note: string | null;
  created_at: string;
}

function friendlyError(error: { code?: string; message?: string }, fallback: string): string {
  const m = error.message ?? '';
  if (error.code === 'P0001' && m) return m;
  if (error.code === '42501' || /row-level security|Accès refusé|not authorized|forbidden/i.test(m)) return 'Accès refusé : réservé à l’administration.';
  if (isModuleMissing(error)) return 'Le suivi financier des commandes fournisseurs n’est pas encore installé en production.';
  return `${fallback}${m ? ` (${m})` : ''}`;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

export type SupplierFinanceResult = { supported: false } | { supported: true; finance: SupplierFinance | null; error?: string };

export async function fetchSupplierFinance(from: string | null, to: string | null): Promise<SupplierFinanceResult> {
  const { data, error } = await supabase.rpc('admin_supplier_finance', { p_from: from, p_to: to });
  if (error) {
    if (isModuleMissing(error)) return { supported: false };
    return { supported: true, finance: null, error: friendlyError(error, 'Impossible de charger le suivi financier.') };
  }
  const d = (data ?? {}) as { totals?: Record<string, unknown>; orders?: Record<string, unknown>[] };
  const t = d.totals ?? {};
  const totals: SupplierFinanceTotals = {
    orders: num(t.orders), paidOrders: num(t.paidOrders), productRevenue: num(t.productRevenue),
    deliveryFeesBilled: num(t.deliveryFeesBilled), purchaseCosts: num(t.purchaseCosts), supplierPaid: num(t.supplierPaid),
    supplierRemaining: num(t.supplierRemaining), supplierPendingPayouts: num(t.supplierPendingPayouts),
    paymentFeesEntered: num(t.paymentFeesEntered), logisticsCostsEntered: num(t.logisticsCostsEntered),
    supplierRefunds: num(t.supplierRefunds), driverBonuses: num(t.driverBonuses), grossMargin: num(t.grossMargin), netMargin: num(t.netMargin),
    ordersWithMissingCost: num(t.ordersWithMissingCost), ordersWithoutLogisticsCost: num(t.ordersWithoutLogisticsCost),
    ordersWithoutPaymentFee: num(t.ordersWithoutPaymentFee), netMarginIsPartial: Boolean(t.netMarginIsPartial),
  };
  const orders: SupplierFinanceOrder[] = (d.orders ?? []).map((o) => ({
    order_id: String(o.order_id), order_number: (o.order_number as string | null) ?? null, created_at: String(o.created_at),
    paid: Boolean(o.paid), product_revenue: num(o.product_revenue), delivery_fee: num(o.delivery_fee),
    purchase_cost: num(o.purchase_cost), cost_missing: Boolean(o.cost_missing), supplier_paid: num(o.supplier_paid),
    supplier_due: num(o.supplier_due), payment_fees: num(o.payment_fees), logistics_costs: num(o.logistics_costs),
    supplier_refunds: num(o.supplier_refunds),
  }));
  return { supported: true, finance: { totals, orders } };
}

export async function addOrderFinanceEntry(orderId: string, kind: FinanceEntryKind, amount: number, note: string): Promise<{ id?: string; error?: string }> {
  const { data, error } = await supabase.rpc('admin_add_order_finance_entry', { p_order_id: orderId, p_kind: kind, p_amount: Math.round(amount), p_note: note.trim() || null });
  if (error) return { error: friendlyError(error, 'Impossible d’enregistrer la saisie.') };
  return { id: typeof data === 'string' ? data : undefined };
}

export async function deleteOrderFinanceEntry(id: string): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_delete_order_finance_entry', { p_id: id });
  return error ? { error: friendlyError(error, 'Impossible de supprimer la saisie.') } : {};
}

export async function fetchOrderFinanceEntries(orderId: string): Promise<{ rows: OrderFinanceEntry[]; error?: string }> {
  const { data, error } = await supabase.from('order_finance_entries')
    .select('id, order_id, kind, amount, note, created_at')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });
  if (error) return { rows: [], error: friendlyError(error, 'Impossible de charger les saisies.') };
  return { rows: ((data ?? []) as OrderFinanceEntry[]).map((r) => ({ ...r, amount: num(r.amount) })) };
}

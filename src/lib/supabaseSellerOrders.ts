import { supabase } from './supabaseClient';
import { normalizeStoredWaist } from '@/lib/waistMeasure';
import { resolveImageUrl } from './supabaseCatalog';
import { isUrgentRow } from './urgentDelivery';
import { canSellerCancel, cancelReasonLabels, isMissingCancelFunction, type CancelReason } from './sellerCancelCore';

// Real Supabase-backed seller order list/detail — orders/order_shops/
// order_items are read directly (never through create_order(), which is
// write-only), scoped to the signed-in seller's own shop.
//
// Column names for orders/order_items follow the pre-existing historical
// schema; order_shops is the newer table added alongside create_order().
// The columns used below that come straight from create_order()'s own
// returned shape (CreatedOrderRow/CreatedOrderShopRow/CreatedOrderItemRow
// in supabaseOrders.ts) are certain: orders.order_number/created_at,
// order_shops.id/order_id/shop_id/fulfillment_type/status/pickup_code/
// subtotal, order_items.id/order_shop_id/product_id/variant_id/
// product_name/selected_options/quantity/unit_price/line_total. Customer
// contact/delivery-detail column names on `orders` were not directly
// inspectable from this environment, so they're read defensively here
// (a couple of plausible snake_case names tried in order) rather than
// assumed outright — if a field renders empty, the actual column is
// likely named differently and this mapping should be adjusted.

export type SellerOrderStatus =
  | 'confirmed' | 'preparing' | 'ready' | 'ready_for_pickup'
  | 'picked_up' | 'delivering' | 'delivered' | 'collected';

interface OrderShopRow {
  id: string;
  order_id: string;
  shop_id: string;
  fulfillment_type: 'delivery' | 'pickup';
  status: string;
  pickup_code: string | null;
  subtotal: number;
  created_at?: string;
  [key: string]: unknown;
}

interface OrderRow {
  id: string;
  order_number: string;
  created_at: string;
  [key: string]: unknown;
}

interface OrderItemRow {
  id: string;
  order_shop_id: string;
  product_id: string;
  variant_id: string | null;
  product_name: string;
  selected_options: Record<string, string> | null;
  quantity: number;
  unit_price: number;
  line_total: number;
  waist_cm?: number | string | null;
}

function firstString(...values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

function customerNameFrom(order: OrderRow): string {
  const first = firstString(order.first_name, order.customer_first_name);
  const last = firstString(order.last_name, order.customer_last_name);
  if (first || last) return [first, last].filter(Boolean).join(' ');
  return firstString(order.customer_name, order.full_name) ?? 'Client';
}

// Confidentialité : les vendeurs ne voient jamais le téléphone ni l'e-mail des clients. On ne lit donc que les
// colonnes utiles à la préparation de la commande (jamais select('*')) ; le livreur Ezial fait le lien avec le client.
const SELLER_ORDER_COLUMNS = 'id, order_number, created_at, first_name, last_name, neighborhood, delivery_address, preferred_delivery_date, preferred_delivery_slot, delivery_notes, is_gift, gift_recipient_name, gift_message, gift_wrap, gift_wrap_fee, is_urgent';

export interface SellerOrderSummary {
  orderShopId: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  itemCount: number;
  shopSubtotal: number;
  fulfillmentType: 'delivery' | 'pickup';
  status: string;
  /** Livraison urgente demandée par le client (seulement si cette boutique est livrée). */
  isUrgent: boolean;
}

// Every order that includes this shop, newest first. Scoped by
// shop_id — combined with the RLS policy on order_shops (see the
// migration handed back alongside this feature), a seller can only ever
// resolve rows for shops they actually own.
export async function fetchSellerOrders(shopId: string): Promise<SellerOrderSummary[]> {
  const { data: shopRows, error } = await supabase
    .from('order_shops')
    .select('*')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false });
  if (error || !shopRows || shopRows.length === 0) return [];

  const rows = shopRows as OrderShopRow[];
  const orderIds = [...new Set(rows.map((r) => r.order_id))];
  const orderShopIds = rows.map((r) => r.id);

  const [{ data: orderRows }, { data: itemRows }] = await Promise.all([
    supabase.from('orders').select(SELLER_ORDER_COLUMNS).in('id', orderIds),
    supabase.from('order_items').select('id, order_shop_id, quantity').in('order_shop_id', orderShopIds),
  ]);

  const orderById = new Map<string, OrderRow>((orderRows ?? []).map((o) => [o.id as string, o as OrderRow]));
  const itemCountByShop = new Map<string, number>();
  for (const item of (itemRows ?? []) as { order_shop_id: string; quantity: number }[]) {
    itemCountByShop.set(item.order_shop_id, (itemCountByShop.get(item.order_shop_id) ?? 0) + (item.quantity ?? 0));
  }

  return rows
    .map((row): SellerOrderSummary | null => {
      const order = orderById.get(row.order_id);
      if (!order) return null;
      return {
        orderShopId: row.id,
        orderNumber: order.order_number ?? '',
        createdAt: order.created_at ?? row.created_at ?? '',
        customerName: customerNameFrom(order),
        itemCount: itemCountByShop.get(row.id) ?? 0,
        shopSubtotal: row.subtotal ?? 0,
        fulfillmentType: row.fulfillment_type ?? 'delivery',
        status: row.status ?? 'confirmed',
        isUrgent: isUrgentRow(order) && (row.fulfillment_type ?? 'delivery') === 'delivery',
      };
    })
    .filter((r): r is SellerOrderSummary => r !== null)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export interface SellerOrderItem {
  id: string;
  productId: string;
  variantId: string | null;
  productName: string;
  imageUrl: string;
  selectedOptions: Record<string, string>;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  // Tissus category only — read from the live products row (order_items
  // itself never snapshots this), null for every other line.
  saleMode: string | null;
  /** Tour de taille demandé par le client (Baya), en cm — à respecter à la préparation. */
  waistCm: number | null;
}

export interface SellerOrderDetail {
  orderShopId: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  fulfillmentType: 'delivery' | 'pickup';
  status: string;
  pickupCode: string | null;
  shopSubtotal: number;
  deliveryAddress: string | null;
  neighborhood: string | null;
  preferredDate: string | null;
  preferredSlot: string | null;
  deliveryNotes: string | null;
  // Gift order — deliveryAddress/neighborhood/deliveryNotes above are
  // already the RECIPIENT's when isGift (create_order() stores them that
  // way). customerName above always stays the buyer's.
  isGift: boolean;
  giftRecipientName: string | null;
  giftMessage: string | null;
  giftWrap: boolean;
  giftWrapFee: number;
  /** Livraison urgente (jour et créneau : preferredDate / preferredSlot). Le supplément revient à Ezial, pas à la boutique. */
  isUrgent: boolean;
  /** Part d'une campagne Ezial que la boutique a acceptée de financer (order_shops.promo_seller_share), déduite automatiquement de sa vente ; 0 sinon (colonne absente avant la migration). */
  promoSellerShare: number;
  items: SellerOrderItem[];
}

// Scoped to the seller's own shop both by RLS and by this explicit
// .eq('shop_id', shopId) — a second, defense-in-depth check so a wrong or
// stale orderShopId (e.g. a link shared between sellers) can never
// resolve a different shop's order, even if the RLS policy were ever
// misconfigured. Also guarantees an order with several shops never
// exposes another shop's items here — order_items is fetched by this
// exact order_shop_id only, never the whole order.
export async function fetchSellerOrderDetail(shopId: string, orderShopId: string): Promise<SellerOrderDetail | null> {
  const { data: shopRow, error } = await supabase
    .from('order_shops')
    .select('*')
    .eq('id', orderShopId)
    .eq('shop_id', shopId)
    .maybeSingle();
  if (error || !shopRow) return null;
  const row = shopRow as OrderShopRow;

  const [{ data: orderRow }, { data: itemRows }] = await Promise.all([
    supabase.from('orders').select(SELLER_ORDER_COLUMNS).eq('id', row.order_id).maybeSingle(),
    supabase.from('order_items').select('*').eq('order_shop_id', orderShopId),
  ]);
  if (!orderRow) return null;
  const order = orderRow as OrderRow;
  const items = (itemRows ?? []) as OrderItemRow[];

  const productIds = [...new Set(items.map((i) => i.product_id))];
  const [{ data: imageRows }, { data: productRows }] = productIds.length > 0
    ? await Promise.all([
        supabase.from('product_images').select('product_id, storage_path, is_primary, sort_order').in('product_id', productIds),
        supabase.from('products').select('id, sale_mode').in('id', productIds),
      ])
    : [{ data: [] }, { data: [] }];

  const saleModeByProduct = new Map<string, string | null>((productRows ?? []).map((p) => [p.id as string, (p.sale_mode as string | null) ?? null]));

  const primaryImageByProduct = new Map<string, string>();
  const sortedImages = [...(imageRows ?? [])].sort(
    (a, b) => (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0) || (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );
  for (const img of sortedImages) {
    const pid = img.product_id as string;
    if (!primaryImageByProduct.has(pid)) primaryImageByProduct.set(pid, resolveImageUrl(img.storage_path as string));
  }

  return {
    orderShopId: row.id,
    orderNumber: order.order_number ?? '',
    createdAt: order.created_at ?? row.created_at ?? '',
    customerName: customerNameFrom(order),
    fulfillmentType: row.fulfillment_type ?? 'delivery',
    status: row.status ?? 'confirmed',
    pickupCode: row.pickup_code ?? null,
    shopSubtotal: row.subtotal ?? 0,
    deliveryAddress: firstString(order.delivery_address, order.address),
    neighborhood: firstString(order.neighborhood),
    preferredDate: firstString(order.preferred_delivery_date, order.delivery_date),
    preferredSlot: firstString(order.preferred_delivery_slot, order.delivery_slot, order.delivery_window),
    deliveryNotes: firstString(order.delivery_notes, order.notes, order.instructions),
    isGift: Boolean(order.is_gift),
    giftRecipientName: firstString(order.gift_recipient_name),
    giftMessage: firstString(order.gift_message),
    giftWrap: Boolean(order.gift_wrap),
    giftWrapFee: (order.gift_wrap_fee as number) ?? 0,
    isUrgent: isUrgentRow(order) && (row.fulfillment_type ?? 'delivery') === 'delivery',
    promoSellerShare: typeof row.promo_seller_share === 'number' && row.promo_seller_share > 0 ? Math.round(row.promo_seller_share) : 0,
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id,
      variantId: it.variant_id ?? null,
      productName: it.product_name ?? '',
      imageUrl: primaryImageByProduct.get(it.product_id) ?? '',
      selectedOptions: it.selected_options ?? {},
      quantity: it.quantity ?? 0,
      unitPrice: it.unit_price ?? 0,
      lineTotal: it.line_total ?? 0,
      saleMode: saleModeByProduct.get(it.product_id) ?? null,
      waistCm: normalizeStoredWaist(it.waist_cm) ?? null,
    })),
  };
}

// Seller-facing MVP progression only — never advances into the delivery
// system's own steps (picked_up/delivering/delivered/collected), which
// are driven elsewhere.
export function nextSellerStatus(fulfillmentType: 'delivery' | 'pickup', status: string): SellerOrderStatus | null {
  if (status === 'confirmed') return 'preparing';
  if (status === 'preparing') return fulfillmentType === 'pickup' ? 'ready_for_pickup' : 'ready';
  return null;
}

export function sellerActionLabel(fulfillmentType: 'delivery' | 'pickup', status: string): string | null {
  if (status === 'confirmed') return 'Commencer la préparation';
  if (status === 'preparing') return fulfillmentType === 'pickup' ? 'Marquer comme prête à récupérer' : 'Marquer comme prête';
  return null;
}

export async function advanceOrderShopStatus(orderShopId: string, nextStatus: SellerOrderStatus): Promise<{ error?: string }> {
  const { error } = await supabase.from('order_shops').update({ status: nextStatus }).eq('id', orderShopId);
  return error ? { error: error.message } : {};
}

// ---------------------------------------------------------------------------
// Annulation par la boutique (« Je ne peux pas honorer cette commande »).
// Tout se passe dans la fonction SQL seller_cancel_order_shop (docs/sql/vendeur-annulation.sql) :
// propriétaire, colis non récupéré, vente non versée, stock, livraison, client, remboursement.
// Tant que la migration n'est pas exécutée, la fonction n'existe pas (PGRST202) : le bouton reste masqué.
// ---------------------------------------------------------------------------

export { canSellerCancel, cancelReasonLabels, type CancelReason };
const isMissingFunction = isMissingCancelFunction;

let cancelAvailable: boolean | null = null;

/**
 * La fonction d'annulation existe-t-elle en base ? Appel de contrôle sans motif : la fonction répond par une erreur
 * métier (« Choisissez un motif… ») si elle est installée, PGRST202 sinon. Résultat gardé pour la session.
 */
export async function isSellerCancelAvailable(): Promise<boolean> {
  if (cancelAvailable !== null) return cancelAvailable;
  const { error } = await supabase.rpc('seller_cancel_order_shop', { p_order_shop_id: '00000000-0000-0000-0000-000000000000', p_reason: null, p_note: null });
  if (isMissingFunction(error)) { cancelAvailable = false; return false; }
  cancelAvailable = true;
  return true;
}

export interface CancelOrderShopResult {
  ok: boolean;
  error?: string;
  /** La fonction n'est pas installée en base : le bouton doit disparaître. */
  unavailable?: boolean;
  already?: boolean;
  refundRequired?: boolean;
  refundAmount?: number;
  orderCancelled?: boolean;
}

/** Annulation par l'administratrice (fonction admin_cancel_order_shop) ; même réponse que celle de la boutique. */
export async function cancelOrderShop(orderShopId: string, reason: CancelReason, note: string, byAdmin = false): Promise<CancelOrderShopResult> {
  const { data, error } = await supabase.rpc(byAdmin ? 'admin_cancel_order_shop' : 'seller_cancel_order_shop', {
    p_order_shop_id: orderShopId,
    p_reason: reason,
    p_note: note.trim() ? note.trim().slice(0, 200) : null,
  });
  if (isMissingFunction(error)) { cancelAvailable = false; return { ok: false, unavailable: true, error: 'Cette fonction n’est pas encore disponible.' }; }
  if (error) return { ok: false, error: error.message || 'Impossible d’annuler la commande. Réessayez.' };
  const r = (data ?? {}) as { already?: boolean; refund_required?: boolean; refund_amount?: number; order_cancelled?: boolean };
  return { ok: true, already: !!r.already, refundRequired: !!r.refund_required, refundAmount: r.refund_amount ?? 0, orderCancelled: !!r.order_cancelled };
}

/** Rétablit une part annulée, payée et non remboursée (fonction admin_restore_order_shop, docs/sql/retablir-commande.sql). */
export async function restoreOrderShop(orderShopId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc('admin_restore_order_shop', { p_order_shop_id: orderShopId });
  return error ? { ok: false, error: error.message || 'Impossible de rétablir la commande. Réessayez.' } : { ok: true };
}

export interface SellerCancellation {
  reason: CancelReason;
  note: string | null;
  cancelledAt: string;
  refundStatus: 'none' | 'to_refund' | 'refunded';
}

/** Motif de l'annulation d'une part (lecture RLS : la boutique concernée seulement). Table absente -> null. */
export async function fetchSellerCancellation(orderShopId: string): Promise<SellerCancellation | null> {
  const { data, error } = await supabase
    .from('order_shop_cancellations')
    .select('reason, note, cancelled_at, refund_status')
    .eq('order_shop_id', orderShopId)
    .maybeSingle();
  if (error || !data) return null;
  const r = data as { reason: CancelReason; note: string | null; cancelled_at: string; refund_status: SellerCancellation['refundStatus'] };
  return { reason: r.reason, note: r.note, cancelledAt: r.cancelled_at, refundStatus: r.refund_status };
}

import { supabase } from './supabaseClient';
import { isUrgentRow, urgentFeeOfRow } from './urgentDelivery';
import { normalizeStoredWaist } from '@/lib/waistMeasure';
import { isDeletedShop, DELETED_SHOP_NAME } from './deletedShop';
import { resolveImageUrl } from './supabaseCatalog';
import { paidAfterwards, type PaidOrderRef } from './failedOrdersCore';

// Real Supabase-backed admin data — orders/order_shops/order_items/shops/
// products read directly, scoped to a verified admin (see the RLS
// migration handed back alongside this feature: admins get their own
// read policies on these tables, additive to whatever already exists —
// nothing here bypasses RLS from the frontend).
//
// Column names certain from create_order()'s own returned shape
// (supabaseOrders.ts): orders.order_number/created_at/status/
// fulfillment_type/payment_method/products_subtotal/delivery_fee/
// total_amount; order_shops.id/order_id/shop_id/fulfillment_type/status/
// subtotal; order_items.id/order_shop_id/product_name/selected_options/
// quantity/unit_price/line_total. Customer name/phone columns on `orders`
// were not directly inspectable from this environment, so they're read
// defensively (a couple of plausible snake_case names tried in order).

function firstString(...values: unknown[]): string | null {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v;
  }
  return null;
}

interface OrderRow {
  id: string;
  order_number: string;
  created_at: string;
  [key: string]: unknown;
}

function customerNameFrom(order: OrderRow): string {
  const first = firstString(order.first_name, order.customer_first_name);
  const last = firstString(order.last_name, order.customer_last_name);
  if (first || last) return [first, last].filter(Boolean).join(' ');
  return firstString(order.customer_name, order.full_name) ?? 'Client';
}

// === Dashboard ===

export interface AdminOrderSummary {
  id: string;
  orderNumber: string;
  createdAt: string;
  customerName: string;
  totalAmount: number;
  fulfillmentType: string;
  status: string;
  // True when at least one of this order's shops is a delivery not yet
  // marked "delivered" — used by the Commandes page's "Livraisons en
  // cours" filter, folding delivery tracking into Commandes instead of a
  // separate main section.
  hasActiveDelivery: boolean;
  /** Livraison urgente (orders.is_urgent ; faux tant que la migration n'est pas exécutée). */
  isUrgent: boolean;
  /** Téléphone de la cliente, pour lui écrire sur WhatsApp. */
  phone: string | null;
}

function mapOrderSummary(row: OrderRow, activeDeliveryOrderIds: Set<string>): AdminOrderSummary {
  return {
    id: row.id,
    orderNumber: row.order_number ?? '',
    createdAt: row.created_at ?? '',
    customerName: customerNameFrom(row),
    totalAmount: (row.total_amount as number) ?? 0,
    fulfillmentType: (row.fulfillment_type as string) ?? 'delivery',
    status: (row.status as string) ?? 'confirmed',
    hasActiveDelivery: activeDeliveryOrderIds.has(row.id),
    isUrgent: isUrgentRow(row),
    phone: firstString(row.phone),
  };
}

async function fetchActiveDeliveryOrderIds(): Promise<Set<string>> {
  const { data } = await supabase.from('order_shops').select('order_id, fulfillment_type, status').eq('fulfillment_type', 'delivery').not('status', 'in', '(delivered,cancelled)');
  return new Set((data ?? []).map((r) => r.order_id as string));
}

export interface AdminDashboardStats {
  totalOrders: number;
  totalShops: number;
  activeProducts: number;
  recentOrders: AdminOrderSummary[];
}

// Une commande dont le paiement n'a jamais abouti (échoué, expiré, abandonné) n'est pas une commande :
// même règle que public.order_is_unpaid() en base (payment_required ET jamais payée).
const REAL_ORDER_FILTER = 'payment_required.eq.false,paid_processed_at.not.is.null';

export async function fetchAdminDashboardStats(): Promise<AdminDashboardStats> {
  const [ordersCountRes, shopsCountRes, productsCountRes, recentRes, activeDeliveryIds] = await Promise.all([
    supabase.from('orders').select('id', { count: 'exact', head: true }).or(REAL_ORDER_FILTER),
    supabase.from('shops').select('id', { count: 'exact', head: true }).neq('status', 'deleted').neq('name', DELETED_SHOP_NAME),
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabase.from('orders').select('*').or(REAL_ORDER_FILTER).order('created_at', { ascending: false }).limit(5),
    fetchActiveDeliveryOrderIds(),
  ]);

  return {
    totalOrders: ordersCountRes.count ?? 0,
    totalShops: shopsCountRes.count ?? 0,
    activeProducts: productsCountRes.count ?? 0,
    recentOrders: ((recentRes.data ?? []) as OrderRow[]).map((row) => mapOrderSummary(row, activeDeliveryIds)),
  };
}

// === Orders ===

export async function fetchAdminOrders(): Promise<AdminOrderSummary[]> {
  const [{ data, error }, activeDeliveryIds, { data: returnedIds }] = await Promise.all([
    supabase.from('orders').select('*').or(REAL_ORDER_FILTER).order('created_at', { ascending: false }),
    fetchActiveDeliveryOrderIds(),
    supabase.rpc('admin_returned_orders'),
  ]);
  if (error || !data) return [];
  const returned = new Set((returnedIds ?? []) as string[]);
  return (data as OrderRow[]).map((row) => { const o = mapOrderSummary(row, activeDeliveryIds); return returned.has(o.id) ? { ...o, status: 'returned' } : o; });
}

/** Articles d'une liste de commandes (photo figée au moment de la commande). Vide si la lecture échoue : la liste reste utilisable. */
export interface AdminOrderPreviewItem { name: string; imageUrl: string; options: string; quantity: number }

export async function fetchOrderPreviewItems(orderIds: string[]): Promise<Record<string, AdminOrderPreviewItem[]>> {
  const out: Record<string, AdminOrderPreviewItem[]> = {};
  const chunks: string[][] = [];
  for (let i = 0; i < orderIds.length; i += 80) chunks.push(orderIds.slice(i, i + 80));
  const parts = await Promise.all(chunks.map((ids) => supabase.from('order_items')
    .select('order_id, product_name, image_url, selected_options, quantity').in('order_id', ids).order('created_at', { ascending: true })));
  for (const { data } of parts) {
    for (const r of data ?? []) {
      (out[r.order_id as string] ??= []).push({
        name: (r.product_name as string) ?? '',
        imageUrl: r.image_url ? resolveImageUrl(r.image_url as string) : '',
        options: Object.values((r.selected_options as Record<string, unknown> | null) ?? {}).filter((v) => typeof v === 'string' && v).join(' · '),
        quantity: Number(r.quantity ?? 1),
      });
    }
  }
  return out;
}

export interface AdminFailedOrder extends AdminOrderSummary {
  phone: string | null;
  firstName: string;
  paymentMethod: string;
  neighborhood: string;
  /** Numéro de la commande payée ensuite par la même cliente, sinon null. */
  recoveredBy: string | null;
}

/** Commandes jamais payées (exclues des autres listes) : les 100 plus récentes. */
export async function fetchAdminFailedOrders(): Promise<AdminFailedOrder[]> {
  const [failed, paid] = await Promise.all([
    supabase.from('orders').select('*').eq('payment_required', true).is('paid_processed_at', null).order('created_at', { ascending: false }).limit(100),
    supabase.from('orders').select('order_number, created_at, phone, customer_id').not('paid_processed_at', 'is', null).order('created_at', { ascending: false }).limit(500),
  ]);
  if (failed.error) throw new Error(failed.error.message);
  const refs: PaidOrderRef[] = (paid.data ?? []).map((r) => ({
    orderNumber: r.order_number as string, createdAt: r.created_at as string, phone: r.phone as string | null, customerId: r.customer_id as string | null,
  }));
  return ((failed.data ?? []) as OrderRow[]).map((row) => {
    const summary = mapOrderSummary(row, new Set());
    const phone = firstString(row.phone);
    return {
      ...summary,
      phone,
      firstName: firstString(row.first_name) ?? '',
      paymentMethod: firstString(row.payment_method) ?? '',
      neighborhood: firstString(row.neighborhood) ?? '',
      recoveredBy: paidAfterwards({ id: row.id, createdAt: row.created_at, status: summary.status, phone, customerId: firstString(row.customer_id) }, refs)?.orderNumber ?? null,
    };
  });
}

export interface AdminOrderItem {
  id: string;
  productName: string;
  imageUrl: string;
  selectedOptions: Record<string, string>;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  // Tissus category only — read from the live products row (order_items
  // itself never snapshots this), null for every other line.
  saleMode: string | null;
  /** Tour de taille (Baya), en cm — null pour tout autre article. */
  waistCm: number | null;
}

export interface AdminOrderShopGroup {
  orderShopId: string;
  shopId: string;
  shopName: string;
  fulfillmentType: 'delivery' | 'pickup';
  status: string;
  subtotal: number;
  items: AdminOrderItem[];
  /** Part annulée, payée et non remboursée : le serveur accepte de la rétablir. */
  canRestore: boolean;
}

export interface AdminOrderDetail {
  id: string;
  orderNumber: string;
  createdAt: string;
  status: string;
  customerName: string;
  /** Prénom et nom tels qu'enregistrés, pour les corriger. */
  firstName: string;
  lastName: string;
  customerPhone: string | null;
  paymentMethod: string;
  fulfillmentType: string;
  productsSubtotal: number;
  deliveryFee: number;
  totalAmount: number;
  shops: AdminOrderShopGroup[];
  // Delivery-only info (fulfillmentType === 'delivery'), read defensively —
  // see the header note on uncertain `orders` column names.
  deliveryNeighborhood: string | null;
  deliveryAddress: string | null;
  deliveryNotes: string | null;
  preferredDeliveryDate: string | null;
  preferredDeliverySlot: string | null;
  deliveryLatitude: number | null;
  deliveryLongitude: number | null;
  // Gift order — when isGift, deliveryAddress/deliveryNotes above are
  // already the RECIPIENT's (create_order() stores them that way; see
  // supabaseOrders.ts). customerName/customerPhone above always stay the
  // buyer's, regardless of giftShowBuyerName (that flag only affects what
  // the recipient — never the seller/admin — is told).
  isGift: boolean;
  giftRecipientName: string | null;
  giftRecipientPhone: string | null;
  giftMessage: string | null;
  giftWrap: boolean;
  giftWrapFee: number;
  /** Promotions et codes déduits des produits, puis de la livraison (0 : aucune ligne affichée). */
  discountAmount: number;
  /** Part de discountAmount qui vient d'un code ou d'une offre ; le reste est le prix promo des articles. */
  promoDiscount: number;
  deliveryDiscount: number;
  /** « Offre « Première commande » », « Code EZIAL2500 »… ; vide si la réduction vient du prix promo d'un article. */
  promotionLabel: string;
  /** Livraison urgente : supplément (déjà compris dans totalAmount), 0 sinon. Jour et créneau : preferredDelivery*. */
  urgentFee: number;
}

export async function fetchAdminOrderDetail(orderId: string): Promise<AdminOrderDetail | null> {
  const { data: orderRow, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !orderRow) return null;
  const order = orderRow as OrderRow;

  const { data: shopRows } = await supabase.from('order_shops').select('*').eq('order_id', orderId);
  const orderShopRows = shopRows ?? [];
  const orderShopIds = orderShopRows.map((r) => r.id as string);
  const shopIds = [...new Set(orderShopRows.map((r) => r.shop_id as string))];

  const [{ data: itemRows }, { data: shopNameRows }, { data: restorableIds }] = await Promise.all([
    orderShopIds.length > 0 ? supabase.from('order_items').select('*').in('order_shop_id', orderShopIds) : Promise.resolve({ data: [] }),
    shopIds.length > 0 ? supabase.from('shops').select('id, name').in('id', shopIds) : Promise.resolve({ data: [] }),
    // Erreur éventuelle -> aucun bouton « Rétablir » (docs/sql/retablir-commande.sql).
    orderShopRows.some((r) => r.status === 'cancelled') ? supabase.rpc('admin_restorable_order_shops', { p_order_id: orderId }) : Promise.resolve({ data: [] }),
  ]);

  const shopNameById = new Map<string, string>((shopNameRows ?? []).map((s) => [s.id as string, s.name as string]));
  const items = itemRows ?? [];

  const productIds = [...new Set(items.map((it) => it.product_id as string))];
  const [{ data: productRows }, { data: imageRows }] = productIds.length > 0
    ? await Promise.all([
        supabase.from('products').select('id, sale_mode').in('id', productIds),
        supabase.from('product_images').select('product_id, storage_path, is_primary, sort_order, media_type').in('product_id', productIds),
      ])
    : [{ data: [] }, { data: [] }];
  const primaryImageByProduct = new Map<string, string>();
  for (const img of [...(imageRows ?? [])]
    .filter((i) => (i.media_type ?? 'image') === 'image')
    .sort((a, b) => (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0) || (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
    const pid = img.product_id as string;
    if (!primaryImageByProduct.has(pid)) primaryImageByProduct.set(pid, resolveImageUrl(img.storage_path as string));
  }
  const saleModeByProduct = new Map<string, string | null>((productRows ?? []).map((p) => [p.id as string, (p.sale_mode as string | null) ?? null]));

  let promotionLabel = order.promo_code ? `Code ${order.promo_code}` : '';
  if (!promotionLabel && order.promotion_id) {
    const { data: promo } = await supabase.from('promotions').select('name').eq('id', order.promotion_id).maybeSingle();
    promotionLabel = promo?.name ? `Offre « ${promo.name} »` : 'Offre Ezial';
  }

  const restorable = new Set((restorableIds ?? []) as string[]);
  const shopsGrouped: AdminOrderShopGroup[] = orderShopRows.map((sr) => ({
    canRestore: restorable.has(sr.id as string),
    orderShopId: sr.id as string,
    shopId: sr.shop_id as string,
    shopName: shopNameById.get(sr.shop_id as string) ?? sr.shop_id as string,
    fulfillmentType: (sr.fulfillment_type as 'delivery' | 'pickup') ?? 'delivery',
    status: (sr.status as string) ?? 'confirmed',
    subtotal: (sr.subtotal as number) ?? 0,
    items: items
      .filter((it) => it.order_shop_id === sr.id)
      .map((it) => ({
        id: it.id as string,
        productName: (it.product_name as string) ?? '',
        imageUrl: primaryImageByProduct.get(it.product_id as string) ?? '',
        selectedOptions: (it.selected_options as Record<string, string>) ?? {},
        quantity: (it.quantity as number) ?? 0,
        unitPrice: (it.unit_price as number) ?? 0,
        lineTotal: (it.line_total as number) ?? 0,
        saleMode: saleModeByProduct.get(it.product_id as string) ?? null,
        waistCm: normalizeStoredWaist(it.waist_cm) ?? null,
      })),
  }));

  return {
    id: order.id,
    orderNumber: order.order_number ?? '',
    createdAt: order.created_at ?? '',
    status: (order.status as string) ?? 'confirmed',
    customerName: customerNameFrom(order),
    firstName: firstString(order.first_name) ?? '',
    lastName: firstString(order.last_name) ?? '',
    customerPhone: firstString(order.phone, order.customer_phone),
    paymentMethod: (order.payment_method as string) ?? '',
    fulfillmentType: (order.fulfillment_type as string) ?? 'delivery',
    productsSubtotal: (order.products_subtotal as number) ?? 0,
    deliveryFee: (order.delivery_fee as number) ?? 0,
    totalAmount: (order.total_amount as number) ?? 0,
    shops: shopsGrouped,
    deliveryNeighborhood: firstString(order.neighborhood, order.delivery_neighborhood),
    deliveryAddress: firstString(order.delivery_address, order.address),
    deliveryNotes: firstString(order.delivery_notes, order.notes),
    preferredDeliveryDate: firstString(order.preferred_delivery_date, order.delivery_date),
    preferredDeliverySlot: firstString(order.preferred_delivery_slot, order.delivery_slot),
    deliveryLatitude: order.delivery_latitude == null ? null : Number(order.delivery_latitude),
    deliveryLongitude: order.delivery_longitude == null ? null : Number(order.delivery_longitude),
    isGift: Boolean(order.is_gift),
    giftRecipientName: firstString(order.gift_recipient_name),
    giftRecipientPhone: firstString(order.gift_recipient_phone),
    giftMessage: firstString(order.gift_message),
    giftWrap: Boolean(order.gift_wrap),
    giftWrapFee: (order.gift_wrap_fee as number) ?? 0,
    discountAmount: Number(order.discount_amount) || 0,
    promoDiscount: Number(order.promo_discount) || 0,
    deliveryDiscount: Number(order.delivery_discount) || 0,
    promotionLabel,
    urgentFee: urgentFeeOfRow(order),
  };
}

// === Shops ===

export interface AdminShopSummary {
  id: string;
  name: string;
  logoUrl: string;
  status: string;
  sellerCode: string | null;
  activeProductCount: number;
  phone: string | null;
  neighborhood: string | null;
  createdAt: string;
  suspensionReason: string | null;
  /** Boutique masquée du public par l'Admin (se lève toute seule : infos complètes ou produit en vente). */
  hidden: boolean;
  subscription: AdminShopSubscription;
}

// Formule d'une boutique, lue côté serveur (seller_subscriptions) : « essai »
// = période d'essai Ezial Plus en cours (pro_until = trial_end, jamais payée),
// « plus » = abonnement payé en cours, « official » = boutique officielle
// (toujours Ezial Plus), « trial_ended » = essai utilisé et terminé, « free »,
// « gift » = accès Ezial Plus offert par un administrateur (premium_grants
// actif ; prioritaire sur l'abonnement lu dans seller_subscriptions, que le
// serveur peut avoir prolongé pour la durée de l'accès offert).
export interface AdminShopSubscription {
  kind: 'official' | 'trial' | 'plus' | 'trial_ended' | 'free' | 'gift';
  /** Fin de l'essai ou de l'abonnement en cours (ISO), sinon null. */
  until: string | null;
  /** Début de l'essai (ISO) : peut être dans le futur (essais ouverts avant le lancement). */
  trialStart: string | null;
  /** Mensualité / période de l'abonnement payé. */
  billingPeriod: string | null;
  daysLeft: number | null;
}

// Newest first — les nouvelles boutiques (activées automatiquement à la
// confirmation de l'e-mail, sans file d'approbation) apparaissent en haut.
// Excludes 'deleted' shops — account deletion anonymizes a shop to this
// status instead of removing the row (order/finance history depends on it
// surviving), but it has no place in the normal admin management list.
export async function fetchAdminShops(): Promise<AdminShopSummary[]> {
  const { data: allShopRows, error } = await supabase.from('shops').select('*').order('created_at', { ascending: false });
  if (error || !allShopRows) return [];
  const shopRows = allShopRows.filter((s) => !isDeletedShop(s));

  const shopIds = shopRows.map((s) => s.id as string);
  const { data: productRows } = shopIds.length > 0
    ? await supabase.from('products').select('shop_id').eq('status', 'active').in('shop_id', shopIds)
    : { data: [] };

  const countByShop = new Map<string, number>();
  for (const p of productRows ?? []) {
    const sid = p.shop_id as string;
    countByShop.set(sid, (countByShop.get(sid) ?? 0) + 1);
  }

  const { data: subRows } = shopIds.length > 0
    ? await supabase.from('seller_subscriptions').select('shop_id, plan, trial_used, trial_start, trial_end, pro_until, billing_period').in('shop_id', shopIds)
    : { data: [] };
  const subByShop = new Map<string, Record<string, unknown>>((subRows ?? []).map((r) => [r.shop_id as string, r as Record<string, unknown>]));

  // Accès offerts actifs. Table absente (migration non exécutée) ou erreur de
  // lecture : ignoré en silence, la liste garde son comportement actuel.
  const giftByShop = new Map<string, string>();
  if (shopIds.length > 0) {
    const { data: giftRows, error: giftError } = await supabase.from('premium_grants').select('shop_id, ends_at').eq('status', 'active').in('shop_id', shopIds);
    if (!giftError) {
      for (const g of (giftRows ?? []) as { shop_id: string; ends_at: string | null }[]) {
        if (g.ends_at && new Date(g.ends_at) > new Date()) giftByShop.set(g.shop_id, g.ends_at);
      }
    }
  }

  const subscriptionFor = (shop: Record<string, unknown>): AdminShopSubscription => {
    if (shop.is_official) return { kind: 'official', until: null, trialStart: null, billingPeriod: null, daysLeft: null };
    const giftEnd = giftByShop.get(shop.id as string);
    if (giftEnd) {
      return { kind: 'gift', until: giftEnd, trialStart: null, billingPeriod: null, daysLeft: Math.max(0, Math.ceil((new Date(giftEnd).getTime() - Date.now()) / 86_400_000)) };
    }
    const sub = subByShop.get(shop.id as string);
    const proUntil = (sub?.pro_until as string | null) ?? null;
    const trialEnd = (sub?.trial_end as string | null) ?? null;
    const trialStart = (sub?.trial_start as string | null) ?? null;
    const billingPeriod = (sub?.billing_period as string | null) ?? null;
    const active = !!proUntil && new Date(proUntil) > new Date();
    const daysLeft = active ? Math.max(0, Math.ceil((new Date(proUntil as string).getTime() - Date.now()) / 86_400_000)) : null;
    if (active && !!trialEnd && proUntil === trialEnd) return { kind: 'trial', until: proUntil, trialStart, billingPeriod: null, daysLeft };
    if (active) return { kind: 'plus', until: proUntil, trialStart, billingPeriod, daysLeft };
    if (sub?.trial_used) return { kind: 'trial_ended', until: trialEnd ?? proUntil, trialStart, billingPeriod, daysLeft: null };
    return { kind: 'free', until: null, trialStart: null, billingPeriod: null, daysLeft: null };
  };

  return shopRows.map((s) => ({
    id: s.id as string,
    name: (s.name as string) ?? '',
    logoUrl: (s.logo_url as string) ?? '',
    status: (s.status as string) ?? 'active',
    subscription: subscriptionFor(s),
    sellerCode: (s.seller_code as string | null) ?? null,
    activeProductCount: countByShop.get(s.id as string) ?? 0,
    phone: (s.phone as string | null) ?? null,
    neighborhood: (s.neighborhood as string | null) ?? null,
    createdAt: (s.created_at as string) ?? '',
    suspensionReason: (s.suspension_reason as string | null) ?? null,
    hidden: !!s.hidden_at,
  }));
}

/** Masque ou ré-affiche une boutique au public (réservé aux administrateurs, vérifié par la base). */
export async function setShopHidden(shopId: string, hidden: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_shop_hidden', { p_shop: shopId, p_hidden: hidden });
  return error ? { error: error.message } : {};
}

// The only client-side way a shop's status ever changes to/from 'active' —
// sellers can never reach this (see the shops UPDATE policy + safety
// trigger in the migration this feature ships with, which block a non-admin
// from changing shops.status at all). `reason` is only ever meaningful (and
// only ever stored) when suspending; reactivating always clears it, so an
// old reason never lingers as if it still applied.
export async function updateShopStatus(shopId: string, status: 'active' | 'suspended' | 'rejected', reason?: string): Promise<{ error?: string }> {
  const { error } = await supabase.from('shops').update({
    status,
    suspension_reason: status === 'suspended' ? (reason?.trim() || null) : null,
  }).eq('id', shopId);
  return error ? { error: error.message } : {};
}

export interface AdminProductSummary {
  id: string;
  name: string;
  imageUrl: string;
  shopId: string;
  shopName: string;
  isOfficialShop: boolean;
  price: number;
  stock: number;
  status: string;
  /** Stock propre d'Ezial : date de disponibilité (products.available_from), null = disponible. */
  availableFrom: string | null;
}

export interface AdminShopDetail {
  id: string;
  name: string;
  logoUrl: string;
  bannerUrl: string;
  status: string;
  sellerCode: string | null;
  description: string;
  phone: string | null;
  neighborhood: string | null;
  address: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  createdAt: string;
  suspensionReason: string | null;
  /** Boutique officielle Ezial (toujours Ezial Plus). */
  isOfficial: boolean;
  products: AdminProductSummary[];
}

export async function fetchAdminShopDetail(shopId: string): Promise<AdminShopDetail | null> {
  const { data: shopRow, error } = await supabase.from('shops').select('*').eq('id', shopId).maybeSingle();
  if (error || !shopRow) return null;

  const [products, ownerRow] = await Promise.all([
    fetchAdminProducts(shopId),
    shopRow.owner_id
      ? supabase.from('profiles').select('first_name, last_name, email').eq('id', shopRow.owner_id as string).maybeSingle().then((r) => r.data)
      : Promise.resolve(null),
  ]);

  const ownerName = ownerRow ? [ownerRow.first_name, ownerRow.last_name].filter(Boolean).join(' ').trim() || null : null;

  return {
    id: shopRow.id as string,
    name: (shopRow.name as string) ?? '',
    logoUrl: (shopRow.logo_url as string) ?? '',
    bannerUrl: (shopRow.cover_url as string) ?? '',
    status: (shopRow.status as string) ?? 'active',
    sellerCode: (shopRow.seller_code as string | null) ?? null,
    description: (shopRow.description as string) ?? '',
    phone: firstString(shopRow.phone),
    neighborhood: firstString(shopRow.neighborhood),
    address: firstString(shopRow.address_text),
    ownerName,
    ownerEmail: (ownerRow?.email as string | null) ?? null,
    createdAt: (shopRow.created_at as string) ?? '',
    suspensionReason: (shopRow.suspension_reason as string | null) ?? null,
    isOfficial: Boolean(shopRow.is_official),
    products,
  };
}

// === Products ===

// Scoped to one shop when shopId is given (used by the shop detail page);
// otherwise every product across every shop (the admin Produits list).
export async function fetchAdminProducts(shopId?: string): Promise<AdminProductSummary[]> {
  // Les produits supprimés par leur vendeur (archivés) ne sont pas listés.
  let query = supabase.from('products').select('*').is('archived_at', null).order('created_at', { ascending: false });
  if (shopId) query = query.eq('shop_id', shopId);
  const { data: rawProductRows, error } = await query;
  if (error || !rawProductRows || rawProductRows.length === 0) return [];

  // ...ni ceux d'une boutique supprimée.
  const { data: ownerShops } = await supabase.from('shops').select('id, name, status').in('id', [...new Set(rawProductRows.map((p) => p.shop_id as string))]);
  const deletedShopIds = new Set((ownerShops ?? []).filter((s) => isDeletedShop(s)).map((s) => s.id as string));
  const productRows = rawProductRows.filter((p) => !deletedShopIds.has(p.shop_id as string));
  if (productRows.length === 0) return [];

  const productIds = productRows.map((p) => p.id as string);
  const shopIds = [...new Set(productRows.map((p) => p.shop_id as string))];

  const [{ data: variantRows }, { data: imageRows }, { data: shopRows }] = await Promise.all([
    supabase.from('product_variants').select('product_id, stock').in('product_id', productIds),
    supabase.from('product_images').select('product_id, storage_path, is_primary, sort_order').in('product_id', productIds),
    // is_official is always needed (to flag the Fournisseur column), even
    // when shopId narrows to a single shop — only the name lookup is
    // skippable then, since the caller already knows which shop it is.
    supabase.from('shops').select('id, name, is_official').in('id', shopIds),
  ]);

  const stockByProduct = new Map<string, number>();
  for (const v of variantRows ?? []) {
    const pid = v.product_id as string;
    stockByProduct.set(pid, (stockByProduct.get(pid) ?? 0) + ((v.stock as number) ?? 0));
  }

  const imagesByProduct = new Map<string, { storagePath: string; isPrimary: boolean; sortOrder: number }[]>();
  for (const img of imageRows ?? []) {
    const pid = img.product_id as string;
    const list = imagesByProduct.get(pid) ?? [];
    list.push({ storagePath: (img.storage_path as string) ?? '', isPrimary: Boolean(img.is_primary), sortOrder: (img.sort_order as number) ?? 0 });
    imagesByProduct.set(pid, list);
  }

  const shopNameById = new Map<string, string>((shopRows ?? []).map((s) => [s.id as string, s.name as string]));
  const isOfficialById = new Map<string, boolean>((shopRows ?? []).map((s) => [s.id as string, Boolean(s.is_official)]));

  return productRows.map((p) => {
    const pid = p.id as string;
    const images = (imagesByProduct.get(pid) ?? []).sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || a.sortOrder - b.sortOrder);
    return {
      id: pid,
      name: (p.name as string) ?? '',
      imageUrl: images[0] ? resolveImageUrl(images[0].storagePath) : '',
      shopId: p.shop_id as string,
      shopName: shopId ? '' : (shopNameById.get(p.shop_id as string) ?? ''),
      isOfficialShop: isOfficialById.get(p.shop_id as string) ?? false,
      price: (p.base_price as number) ?? 0,
      stock: stockByProduct.get(pid) ?? 0,
      status: (p.status as string) ?? 'draft',
      availableFrom: (p.available_from as string | null | undefined) ?? null,
    };
  });
}

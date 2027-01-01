import { variantColor } from './colorPhotoCore';
import { supabase } from './supabaseClient';
import { fetchAllRows, chunk, ID_BATCH } from './supabasePaging';
import { isProductUuid } from './productUrl';
import { displayDetailValue } from './otherOption';
import type { Product, VariantOption, VariantPrice } from '@/data/products';
import type { Shop } from '@/data/shops';
import type { CategoryId } from '@/data/categories';
import { sortSizes } from '@/shared/clothingSizes';
import { sortVolumes } from './variantValues';
import { parseQuantityPrices } from './quantityPriceCore';

// Reads the real catalog from Supabase and adapts it to the exact `Product` /
// `Shop` shapes the frontend already uses (src/data/products.ts,
// src/data/shops.ts). This is preparation only: nothing in the app calls
// this yet, src/data/products.ts is still the live source, and no display
// code has been touched.
//
// Column names below match the verified live schema exactly — no guessed
// or nonexistent columns (no old_price, no review_count, etc.).
//
// Relies entirely on the existing RLS policies to scope `shops` and
// `products` to active rows — no client-side status filter is applied
// here (the exact "active" value isn't known from the column list alone,
// and RLS already enforces it correctly).
//
//   public.shops:            id, owner_id, name, slug, description, phone,
//                             neighborhood, address_text, logo_url,
//                             cover_url, status, seller_code, pin_hash,
//                             active_product_limit, is_official, created_at,
//                             updated_at
//   public.products:         id, shop_id, reference, name, description,
//                             category, subcategory, base_price, status,
//                             is_promo, promo_price, promo_start, promo_end,
//                             descriptive_attributes (jsonb), created_at,
//                             updated_at
//   public.product_images:   id, product_id, storage_path, is_primary,
//                             sort_order, created_at
//   public.product_variants: id, product_id, attributes (jsonb), price,
//                             stock, created_at, updated_at
//
// Frontend fields with no Supabase equivalent at all come back as a neutral
// default (see the mapping functions below) rather than an invented column.

// product_images.storage_path is a Supabase Storage path, not a URL.
// Confirmed bucket name: product-images.
export const PRODUCT_IMAGES_BUCKET = 'product-images';

// Same placeholder image SmartImage already falls back to on load error —
// used here so a product with no product_images row never gets an empty
// <img src>, without touching SmartImage/ProductCard.
const FALLBACK_PRODUCT_IMAGE = `${import.meta.env.BASE_URL}ezial-fallback.webp`;

export function resolveImageUrl(storagePath: string): string {
  if (!storagePath) return '';
  if (/^https?:\/\//.test(storagePath)) return storagePath; // already a full URL
  return supabase.storage.from(PRODUCT_IMAGES_BUCKET).getPublicUrl(storagePath).data.publicUrl;
}

// Colonnes lues pour l'affichage public — jamais select('*') : une liste
// explicite n'envoie que ce que mapShop/mapProduct utilisent (mesuré le
// 24 nov. 2026 sur les 71 produits actifs : ~184 Ko de JSON avec '*', ~146 Ko
// avec ces colonnes) et ne transporte plus vers le navigateur des champs
// internes des boutiques (pin_hash, seller_code, owner_id, téléphone...).
// Chaque nom ci-dessous existe en production (information_schema vérifié).
export const PUBLIC_SHOP_COLUMNS = 'id, name, slug, description, neighborhood, address_text, logo_url, cover_url, status, is_official, pickup_enabled, latitude, longitude, created_at';
export const PUBLIC_PRODUCT_COLUMNS = 'id, slug, shop_id, reference, name, description, category, subcategory, base_price, status, is_promo, promo_price, promo_start, promo_end, descriptive_attributes, created_at, fabric_type, sale_mode, availability_status, quantity_prices, urgent_ok, ready_days, gift_product_id';
export const PUBLIC_PRODUCT_IMAGE_COLUMNS = 'id, product_id, storage_path, is_primary, sort_order, media_type, thumbnail_storage_path, variant_id, color';
export const PUBLIC_PRODUCT_VARIANT_COLUMNS = 'id, product_id, attributes, price, stock';

interface ShopRow {
  id: string;
  owner_id?: string | null;
  name: string;
  slug?: string | null;
  description?: string | null;
  phone?: string | null;
  neighborhood?: string | null;
  address_text?: string | null;
  logo_url?: string | null;
  cover_url?: string | null;
  status?: string | null;
  seller_code?: string | null;
  pin_hash?: string | null;
  active_product_limit?: number | null;
  is_official?: boolean | null;
  pickup_enabled?: boolean | null;
  latitude?: number | null;
  longitude?: number | null;
  created_at?: string;
  updated_at?: string;
}

interface ProductRow {
  id: string;
  slug?: string | null;
  shop_id: string;
  reference?: string | null;
  name: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  base_price: number;
  status?: string | null;
  is_promo?: boolean | null;
  promo_price?: number | null;
  promo_start?: string | null;
  promo_end?: string | null;
  descriptive_attributes?: Record<string, string[]> | null;
  created_at?: string;
  updated_at?: string;
  // Tissus category only — see the Phase 1 migration. Null for every other
  // category's row.
  fabric_type?: string | null;
  sale_mode?: string | null;
  availability_status?: string | null;
  quantity_prices?: unknown;
  urgent_ok?: boolean | null;
  ready_days?: number | null;
  gift_product_id?: string | null;
}

interface ProductImageRow {
  id: string;
  product_id: string;
  storage_path?: string | null;
  is_primary?: boolean | null;
  sort_order?: number | null;
  created_at?: string;
  // Added by the media migration (see migration-media.sql). Absent/null on
  // any row inserted before that migration ran — treated as 'image'.
  media_type?: string | null;
  original_storage_path?: string | null;
  branding_overlay?: Record<string, unknown> | null;
  // Added by the thumbnail migration — absent/null on any row inserted
  // before it (and on any photo uploaded before the thumbnail generation
  // itself shipped, even after the column exists).
  thumbnail_storage_path?: string | null;
  // Variante (donc couleur) à laquelle la photo est associée, quand il y en a une.
  variant_id?: string | null;
  // Couleur montrée par la photo (docs/sql/photo-par-couleur.sql) ; prioritaire sur variant_id.
  color?: string | null;
}

interface ProductVariantRow {
  id: string;
  product_id: string;
  attributes: Record<string, unknown> | null;
  price?: number | null;
  stock?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface SupabaseCatalogResult {
  products: Product[];
  shops: Shop[];
  /** One message per failed query/step — non-fatal, partial results are still returned. */
  errors: string[];
}

function mapShop(row: ShopRow, premiumShopIds?: Set<string>): Shop {
  return {
    id: row.id,
    slug: row.slug ?? undefined,
    name: row.name,
    banner: row.cover_url ?? '',
    logo: row.logo_url ?? '',
    // No Supabase equivalent — neutral defaults, not invented columns.
    followers: 0,
    description: row.description ?? '',
    // shops.neighborhood ("quartier") is the closest real-data fit for the
    // Shop.city field the UI already renders — previously hardcoded to ''
    // here, which silently dropped a real shop's location everywhere it's
    // displayed (ShopPage, ShopCard).
    city: row.neighborhood ?? '',
    rating: 0,
    reviewCount: 0,
    address: row.address_text ?? '',
    // Was hardcoded false here, so no real shop could ever offer pickup at
    // checkout even after a seller enabled it in "Ma boutique" — shops.
    // pickup_enabled was already a real, seller-settable column, just never
    // read on this side.
    pickupEnabled: Boolean(row.pickup_enabled),
    pickupEta: '',
    isOfficial: Boolean(row.is_official),
    isPremium: premiumShopIds?.has(row.id) ?? false,
    latitude: row.latitude ?? undefined,
    longitude: row.longitude ?? undefined,
  };
}

function sortedRowsForProduct(productId: string, imageRows: ProductImageRow[]): ProductImageRow[] {
  return imageRows
    .filter((img) => img.product_id === productId)
    .sort((a, b) => (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0) || (a.sort_order ?? 0) - (b.sort_order ?? 0));
}

// Excludes video rows on purpose — `images: string[]` is consumed broadly
// (ProductCard, category thumbnails...) by code that only ever renders an
// <img>, so a video URL must never end up in it.
// The primary photo's dedicated small crop, if one was generated for it —
// undefined for any product whose primary photo predates this feature, so
// callers fall back to the full-size image (`images[0]`) exactly as before.
function thumbnailUrlForProduct(productId: string, imageRows: ProductImageRow[]): string | undefined {
  const primary = sortedRowsForProduct(productId, imageRows).find((img) => img.media_type !== 'video');
  if (!primary?.thumbnail_storage_path) return undefined;
  return resolveImageUrl(primary.thumbnail_storage_path) || undefined;
}

function imagesForProduct(productId: string, imageRows: ProductImageRow[]): string[] {
  return sortedRowsForProduct(productId, imageRows)
    .filter((img) => img.media_type !== 'video')
    .map((img) => resolveImageUrl(img.storage_path ?? ''))
    .filter(Boolean);
}

// Full ordered photo+video list (primary first, then sort_order) for the
// product gallery, which — unlike `images` — knows how to render a video.
// thumbnailUrl carries each photo's own 240x300 crop (generated for every
// upload, not just the primary one) so the gallery's thumbnail strip never
// has to download the full-size image just to render a 56px square.
function mediaForProduct(productId: string, imageRows: ProductImageRow[]): { url: string; type: 'image' | 'video'; thumbnailUrl?: string }[] {
  return sortedRowsForProduct(productId, imageRows)
    .map((img) => ({
      url: resolveImageUrl(img.storage_path ?? ''),
      type: img.media_type === 'video' ? ('video' as const) : ('image' as const),
      thumbnailUrl: img.thumbnail_storage_path ? (resolveImageUrl(img.thumbnail_storage_path) || undefined) : undefined,
    }))
    .filter((item) => item.url);
}

function variantRowsForProduct(productId: string, variantRows: ProductVariantRow[]): ProductVariantRow[] {
  return variantRows.filter((row) => row.product_id === productId && row.attributes);
}

/**
 * Photo à afficher quand le client choisit une couleur : position (dans la galerie) de la photo associée à une
 * variante de cette couleur. Absent pour les produits sans photo associée à une couleur.
 */
function colorMediaIndexForProduct(productId: string, imageRows: ProductImageRow[], variantRows: ProductVariantRow[]): Record<string, number> | undefined {
  const sorted = sortedRowsForProduct(productId, imageRows);
  const colorOfVariant = new Map<string, string>();
  for (const v of variantRowsForProduct(productId, variantRows)) {
    const color = variantColor(v.attributes);
    if (color) colorOfVariant.set(v.id, color);
  }
  const out: Record<string, number> = {};
  sorted.forEach((img, index) => {
    const color = img.color || (img.variant_id ? colorOfVariant.get(img.variant_id) : undefined);
    if (color && img.media_type !== 'video' && !(color in out)) out[color] = index;
  });
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Attribute names + the distinct values seen across all variant rows, for rendering selectable options. */
function variantOptionsForProduct(productId: string, variantRows: ProductVariantRow[]): VariantOption[] {
  const grouped = new Map<string, string[]>();
  for (const row of variantRowsForProduct(productId, variantRows)) {
    for (const [name, value] of Object.entries(row.attributes ?? {})) {
      if (typeof value !== 'string') continue;
      const values = grouped.get(name) ?? [];
      if (!values.includes(value)) values.push(value);
      grouped.set(name, values);
    }
  }
  // Tailles dans l'ordre naturel (XS → 6XL, 24 → 60…), sans conversion.
  return [...grouped.entries()].map(([name, values]) => ({ name, values: /^taille$/i.test(name) ? sortSizes(values) : /^volume$/i.test(name) ? sortVolumes(values) : values }));
}

/** Each row is one full attribute combination with its own price/stock — maps 1:1 to VariantPrice. */
function variantPricesForProduct(productId: string, variantRows: ProductVariantRow[]): VariantPrice[] {
  return variantRowsForProduct(productId, variantRows).map((row) => ({
    id: row.id,
    conditions: row.attributes as Record<string, string>,
    price: row.price ?? 0,
    stock: row.stock ?? undefined,
  }));
}

function isPromoActive(row: ProductRow): boolean {
  if (!row.is_promo) return false;
  const now = Date.now();
  if (row.promo_start && now < new Date(row.promo_start).getTime()) return false;
  if (row.promo_end && now > new Date(row.promo_end).getTime()) return false;
  return true;
}

// products.descriptive_attributes (style, type de vêtement, matière...) has
// no dedicated Product field — it maps onto the existing details list
// (already rendered as the "Détails" tab on ProductPage), one row per
// attribute group.
// « Fait à la main » sert au filtre et à la vignette de l'accueil, pas à la
// liste des caractéristiques de la fiche (demande du 4 déc. 2026).
const HIDDEN_DETAIL_LABELS = new Set(['Fait à la main']);

function detailsFromDescriptiveAttributes(attrs: Record<string, string[]> | null | undefined): { label: string; value: string }[] {
  if (!attrs) return [];
  return Object.entries(attrs)
    .filter(([label, values]) => !HIDDEN_DETAIL_LABELS.has(label) && Array.isArray(values))
    .map(([label, values]) => ({ label, value: values.map(displayDetailValue).filter(Boolean).join(', ') }))
    .filter((d) => d.value !== '');
}

interface ReviewStats { average: number; count: number }

function mapProduct(row: ProductRow, imageRows: ProductImageRow[], variantRows: ProductVariantRow[], reviewStats?: Map<string, ReviewStats>): Product {
  const promoActive = isPromoActive(row);
  const images = imagesForProduct(row.id, imageRows);
  const media = mediaForProduct(row.id, imageRows);
  const variants = variantRowsForProduct(row.id, variantRows);
  const stockFromVariants = variants.reduce((sum, v) => sum + (v.stock ?? 0), 0);
  const stats = reviewStats?.get(row.id);

  return {
    id: row.id,
    slug: row.slug ?? undefined,
    reference: row.reference ?? '',
    name: row.name,
    shopId: row.shop_id,
    category: (row.category ?? '') as CategoryId,
    subcategory: row.subcategory ?? '',
    price: promoActive ? (row.promo_price ?? row.base_price) : row.base_price,
    oldPrice: promoActive ? row.base_price : undefined,
    images: images.length > 0 ? images : [FALLBACK_PRODUCT_IMAGE],
    media: media.length > 0 ? media : [{ url: FALLBACK_PRODUCT_IMAGE, type: 'image' as const }],
    thumbnailUrl: thumbnailUrlForProduct(row.id, imageRows),
    colorMediaIndex: colorMediaIndexForProduct(row.id, imageRows, variantRows),
    // Real aggregate from public.reviews (RLS already scopes this to
    // is_hidden = false for a normal customer-facing query — a moderated
    // review never counts toward what's shown here). undefined (not 0)
    // when there are no reviews yet, so callers can tell "no reviews" from
    // "reviewed, average 0" apart.
    rating: stats?.average,
    reviewCount: stats?.count,
    // products has no stock column in this schema — stock lives on
    // product_variants. Summed here when the product has variants; a
    // product with none has no stock source at all, so it defaults to 0.
    stock: variants.length > 0 ? stockFromVariants : 0,
    variants: variantOptionsForProduct(row.id, variantRows),
    description: row.description ?? '',
    details: detailsFromDescriptiveAttributes(row.descriptive_attributes),
    handmade: (row.descriptive_attributes?.['Fait à la main'] ?? []).includes('Oui'),
    delivery: '',
    pickup: undefined,
    isNew: undefined,
    isTrending: undefined,
    isPromo: promoActive,
    reviews: [], // no Supabase source (not part of this step's tables)
    variantPrices: variantPricesForProduct(row.id, variantRows),
    quantityPrices: parseQuantityPrices(row.quantity_prices),
    urgentOk: row.urgent_ok !== false,
    readyDays: row.ready_days ?? undefined,
    giftProductId: row.gift_product_id ?? undefined,
    texture: undefined,
    hairMaterial: undefined,
    gender: undefined,
    shoeGender: undefined,
    createdAt: row.created_at,
    fabricType: row.fabric_type ?? undefined,
    saleMode: (row.sale_mode as Product['saleMode']) ?? undefined,
    availabilityStatus: (row.availability_status as Product['availabilityStatus']) ?? undefined,
  };
}

/**
 * Centralized fetch: active shops + active products (with their images and
 * variants), already adapted to the frontend's Product/Shop shapes.
 *
 * Four separate queries joined client-side by id, rather than one nested
 * PostgREST select — more resilient to unknown/ambiguous foreign key setups
 * on a schema this code hasn't queried directly before.
 *
 * products.status is filtered to 'active' explicitly here, on top of RLS —
 * the exact accepted values (draft/active/flagged/disabled) are now known
 * (see SupabaseProductStatus in supabaseSellerProducts.ts), so a draft,
 * flagged or disabled product is never shown publicly even if a given RLS
 * policy turns out to be broader than intended. shops.status is now also
 * filtered to 'active' here (the shop-onboarding/approval workflow gives
 * it that exact value once an admin approves a shop) — a shop still in
 * 'draft'/'pending'/'suspended'/'rejected', and every product that belongs
 * to it, must never be publicly reachable even if RLS is broader than
 * intended.
 */
export async function fetchActiveCatalogFromSupabase(): Promise<SupabaseCatalogResult> {
  const errors: string[] = [];

  // Une SEULE étape réseau : les produits arrivent avec leurs photos et leurs
  // variantes (relations product_images / product_variants), en parallèle des
  // boutiques. Avant, le catalogue enchaînait produits, puis photos et
  // variantes, puis avis : chaque étape coûte un aller-retour complet sur
  // téléphone. Les avis (notes) sont ajoutés juste après l'affichage par
  // AppContext (fetchReviewStatsForProducts), ils ne bloquent plus la page.
  // Si la lecture groupée est refusée, on retombe sur l'ancienne lecture.
  // Lecture PAR PAGES (voir supabasePaging.ts) : Supabase s'arrête sans erreur à
  // 1 000 lignes par réponse, le catalogue serait tronqué en silence au-delà.
  // Tri stable (date puis identifiant) pour que les pages ne se chevauchent pas.
  const [shopsRes, productsRes, premiumRes] = await Promise.all([
    fetchAllRows<ShopRow>((from, to) => supabase.from('shops').select(PUBLIC_SHOP_COLUMNS).eq('status', 'active').order('created_at').order('id').range(from, to)),
    fetchAllRows<ProductRow & { product_images?: ProductImageRow[]; product_variants?: ProductVariantRow[] }>((from, to) =>
      supabase.from('products').select(`${PUBLIC_PRODUCT_COLUMNS}, product_images(${PUBLIC_PRODUCT_IMAGE_COLUMNS}), product_variants(${PUBLIC_PRODUCT_VARIANT_COLUMNS})`).eq('status', 'active').order('created_at').order('id').range(from, to)),
    // Non-fatal on its own: a seller_subscriptions row or a stale deploy
    // of this RPC never blocks the rest of the catalog — every shop just
    // falls back to isPremium = false until it resolves.
    supabase.rpc('active_premium_shop_ids'),
  ]);

  let productsData: (ProductRow & { product_images?: ProductImageRow[]; product_variants?: ProductVariantRow[] })[] = productsRes.data;
  const groupedRead = !productsRes.error;
  if (!groupedRead) {
    // Repli : lecture simple des produits (par pages), puis photos et variantes à part.
    const plain = await fetchAllRows<ProductRow>((from, to) => supabase.from('products').select(PUBLIC_PRODUCT_COLUMNS).eq('status', 'active').order('created_at').order('id').range(from, to));
    if (plain.error) errors.push(`products: ${plain.error.message}`);
    productsData = plain.data;
  }
  if (shopsRes.error) errors.push(`shops: ${shopsRes.error.message}`);
  if (premiumRes.error) errors.push(`active_premium_shop_ids: ${premiumRes.error.message}`);
  const premiumShopIds = new Set((premiumRes.data ?? []) as string[]);

  const shopRows = shopsRes.data;
  const activeShopIds = new Set(shopRows.map((s) => s.id));
  // A product's own status can be 'active' while its shop isn't (still in
  // onboarding, suspended...) — never shown publicly either way.
  const productRows = (productsData ?? []).filter((p) => activeShopIds.has(p.shop_id));
  const productIds = productRows.map((p) => p.id);

  const imageRows: ProductImageRow[] = [];
  const variantRows: ProductVariantRow[] = [];
  // Notes : ajoutées après l'affichage (voir plus haut), jamais dans cette étape.
  const reviewStats = new Map<string, ReviewStats>();

  if (groupedRead) {
    for (const row of productRows as { product_images?: ProductImageRow[]; product_variants?: ProductVariantRow[] }[]) {
      if (row.product_images) imageRows.push(...row.product_images);
      if (row.product_variants) variantRows.push(...row.product_variants);
    }
  } else if (productIds.length > 0) {
    // Lots d'identifiants : jamais une adresse de requête démesurée.
    const batches = chunk(productIds, ID_BATCH);
    const [imagesRes, variantsRes] = await Promise.all([
      Promise.all(batches.map((ids) => supabase.from('product_images').select(PUBLIC_PRODUCT_IMAGE_COLUMNS).in('product_id', ids))),
      Promise.all(batches.map((ids) => supabase.from('product_variants').select(PUBLIC_PRODUCT_VARIANT_COLUMNS).in('product_id', ids))),
    ]);
    for (const r of imagesRes) { if (r.error) errors.push(`product_images: ${r.error.message}`); else imageRows.push(...((r.data ?? []) as ProductImageRow[])); }
    for (const r of variantsRes) { if (r.error) errors.push(`product_variants: ${r.error.message}`); else variantRows.push(...((r.data ?? []) as ProductVariantRow[])); }
  }

  return {
    shops: shopRows.map((row) => mapShop(row, premiumShopIds)),
    products: productRows.map((row) => mapProduct(row, imageRows, variantRows, reviewStats)),
    errors,
  };
}

export interface SupabaseProductDetailResult {
  /** null when the id doesn't resolve to any publicly visible product — either it doesn't exist, or it isn't 'active' (draft/flagged/disabled are never returned here). */
  product: Product | null;
  /** null when the product's shop row itself couldn't be found — the product can still render without it. */
  shop: Shop | null;
  error?: string;
}

/**
 * Resolves a single product by id or slug straight from Supabase — used by
 * ProductPage so a real product's own detail page doesn't depend on the
 * static mock catalog at all. Mirrors fetchActiveCatalogFromSupabase's
 * shape/mapping exactly (same row types, same mapProduct/mapShop), just
 * scoped to one id instead of the whole catalog.
 *
 * The 'active' filter is applied client-side here for the same reason as
 * above — a draft/flagged/disabled product must never be reachable by
 * guessing or sharing its URL, on top of whatever RLS already enforces.
 */
/**
 * Nom du fournisseur d'un produit, affiché sur la fiche (Ezial Boutique
 * uniquement). Lu par une fonction serveur qui ne renvoie QUE le nom, pour un
 * produit actif de la boutique officielle : jamais la table interne
 * product_suppliers, jamais d'autres informations. Tant que la fonction n'est
 * pas installée (docs/sql/fournisseur-public.sql), aucun fournisseur n'est affiché.
 */
export async function fetchPublicProductSupplier(productId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('public_product_suppliers', { p_product_ids: [productId] });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const name = (data[0] as { supplier?: string | null }).supplier;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

export async function fetchProductDetailFromSupabase(productKey: string): Promise<SupabaseProductDetailResult> {
  // One round trip instead of three in a row (product, then photos / variants /
  // shop): the product, its photos, its variants and its shop come back
  // together, and the list of Premium shops is asked at the same time. If the
  // server refuses this grouped read for any reason, the previous step-by-step
  // read below is used unchanged.
  const premiumPromise = supabase.rpc('active_premium_shop_ids');
  const grouped = await supabase
    .from('products')
    .select(`${PUBLIC_PRODUCT_COLUMNS}, product_images(${PUBLIC_PRODUCT_IMAGE_COLUMNS}), product_variants(${PUBLIC_PRODUCT_VARIANT_COLUMNS}), shops(${PUBLIC_SHOP_COLUMNS})`)
    .eq(isProductUuid(productKey) ? 'id' : 'slug', productKey)
    .eq('status', 'active')
    .maybeSingle();
  if (!grouped.error) {
    if (!grouped.data) return { product: null, shop: null };
    const { product_images, product_variants, shops: embeddedShop, ...productFields } = grouped.data as unknown as ProductRow & {
      product_images?: ProductImageRow[] | null;
      product_variants?: ProductVariantRow[] | null;
      shops?: ShopRow | ShopRow[] | null;
    };
    const shopRow = (Array.isArray(embeddedShop) ? embeddedShop[0] : embeddedShop) ?? null;
    // Same rule as the step-by-step read: never reachable when the shop is not active.
    if (!shopRow || shopRow.status !== 'active') return { product: null, shop: null };
    const premiumShopIds = new Set(((await premiumPromise).data ?? []) as string[]);
    return {
      product: mapProduct(productFields as ProductRow, product_images ?? [], product_variants ?? []),
      shop: mapShop(shopRow, premiumShopIds),
    };
  }
  return fetchProductDetailStepByStep(productKey);
}

async function fetchProductDetailStepByStep(productKey: string): Promise<SupabaseProductDetailResult> {
  const { data: productRow, error: productError } = await supabase
    .from('products')
    .select(PUBLIC_PRODUCT_COLUMNS)
    .eq(isProductUuid(productKey) ? 'id' : 'slug', productKey)
    .eq('status', 'active')
    .maybeSingle();

  if (productError) return { product: null, shop: null, error: productError.message };
  if (!productRow) return { product: null, shop: null };

  const row = productRow as ProductRow;

  const [imagesRes, variantsRes, shopRes, premiumRes] = await Promise.all([
    supabase.from('product_images').select(PUBLIC_PRODUCT_IMAGE_COLUMNS).eq('product_id', row.id),
    supabase.from('product_variants').select(PUBLIC_PRODUCT_VARIANT_COLUMNS).eq('product_id', row.id),
    supabase.from('shops').select(PUBLIC_SHOP_COLUMNS).eq('id', row.shop_id).maybeSingle(),
    supabase.rpc('active_premium_shop_ids'),
  ]);

  // Images/variants/shop failures are non-fatal — the product itself was
  // found, so it still renders (just without that piece) rather than
  // turning a partial failure into a full "not found".
  const imageRows = (imagesRes.data ?? []) as ProductImageRow[];
  const variantRows = (variantsRes.data ?? []) as ProductVariantRow[];
  const shopRow = (shopRes.data ?? null) as ShopRow | null;
  const premiumShopIds = new Set((premiumRes.data ?? []) as string[]);

  // A product can be 'active' while its own shop is still in onboarding,
  // suspended or rejected — never reachable directly by id in that case
  // either, matching the listing-level filter above.
  if (!shopRow || shopRow.status !== 'active') return { product: null, shop: null };

  return {
    product: mapProduct(row, imageRows, variantRows),
    shop: mapShop(shopRow, premiumShopIds),
  };
}

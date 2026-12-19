import { supabase } from './supabaseClient';
import { fetchAllRows, chunk, ID_BATCH } from './supabasePaging';
import { isRpcMissing } from './supabaseFeatureDetect';
import { PRODUCT_IMAGES_BUCKET, resolveImageUrl } from './supabaseCatalog';
import { reduceImageForUpload } from '@/utils/imageOptimize';

// Review photos are illustrative, never zoomed into full-screen — 1280px on
// the long side is plenty, resized and re-encoded as WebP before upload
// instead of storing a phone camera's original file.
const REVIEW_PHOTO_MAX_DIMENSION = 1280;

// Real Supabase-backed product reviews — public.reviews / review_images
// (see the migration this feature ships with). RLS: published reviews
// (is_hidden = false) are publicly readable; a review is only ever
// created/edited/deleted by its own author (one review per user per
// product — see the unique constraint); admins can hide an abusive one.

export interface ReviewImage {
  id: string;
  url: string;
}

export interface Review {
  id: string;
  productId: string;
  // null once the author's account has been deleted — the review itself
  // is kept (see delete-account), only its authorship is anonymized.
  userId: string | null;
  rating: number;
  comment: string;
  createdAt: string;
  images: ReviewImage[];
}

export interface ReviewStats {
  average: number;
  count: number;
}

interface ReviewRow {
  id: string;
  product_id: string;
  user_id: string | null;
  rating: number;
  comment: string | null;
  created_at: string;
}

interface ReviewImageRow {
  id: string;
  review_id: string;
  storage_path: string;
}

// Notes de tous les produits d'un coup (cartes de l'accueil, listes).
// 1) Une fonction serveur renvoie directement une ligne par produit noté
//    (moyenne + nombre d'avis publics) : quelques octets, quel que soit le
//    nombre d'avis, et aucune liste d'identifiants dans l'adresse.
//    Voir docs/sql/avis-statistiques-publiques.sql.
// 2) Tant qu'elle n'est pas installée : lecture des notes par lots
//    d'identifiants (jamais une adresse démesurée), calculée sur l'appareil.
export async function fetchReviewStatsForProducts(productIds: string[]): Promise<Map<string, ReviewStats>> {
  const stats = new Map<string, ReviewStats>();
  if (productIds.length === 0) return stats;

  const wanted = new Set(productIds);
  const rpc = await fetchAllRows<{ product_id: string; average: number | string; review_count: number | string }>((from, to) =>
    supabase.rpc('public_review_stats').order('product_id').range(from, to));
  if (!rpc.error) {
    for (const row of rpc.data) {
      const count = Number(row.review_count);
      const average = Number(row.average);
      if (wanted.has(row.product_id) && count > 0 && Number.isFinite(average)) stats.set(row.product_id, { average, count });
    }
    return stats;
  }

  const byProduct = new Map<string, number[]>();
  const batches = await Promise.all(chunk(productIds, ID_BATCH).map((ids) => supabase.from('reviews').select('product_id, rating').in('product_id', ids)));
  for (const { data, error } of batches) {
    if (error || !data) continue;
    for (const row of data as { product_id: string; rating: number }[]) {
      const list = byProduct.get(row.product_id) ?? [];
      list.push(row.rating);
      byProduct.set(row.product_id, list);
    }
  }
  for (const [productId, ratings] of byProduct) {
    stats.set(productId, { average: ratings.reduce((s, r) => s + r, 0) / ratings.length, count: ratings.length });
  }
  return stats;
}

export interface FetchProductReviewsResult {
  reviews: Review[];
  stats: ReviewStats;
}

// Deliberately does NOT compute purchase eligibility (used to, via
// getUser() + a 3-query purchase check, always run up-front — turning
// every single product-page visit into up to 6 sequential round trips
// before the page had anything to show, the actual cause of "les fiches
// produits sont trop lentes"). Reviews/stats are needed immediately (the
// star rating and the "Avis (n)" tab count show right away); whether the
// current user is allowed to write one is only needed once they open the
// Avis tab, so that check now lives in checkCanReview() below, called
// lazily from there.
export async function fetchProductReviews(productId: string): Promise<FetchProductReviewsResult> {
  const { data: reviewRows } = await supabase.from('reviews').select('*').eq('product_id', productId).order('created_at', { ascending: false });
  const rows = (reviewRows ?? []) as ReviewRow[];
  if (rows.length === 0) return { reviews: [], stats: { average: 0, count: 0 } };

  const reviewIds = rows.map((r) => r.id);
  const { data: imageRows } = await supabase.from('review_images').select('*').in('review_id', reviewIds);
  const imagesByReview = new Map<string, ReviewImage[]>();
  for (const img of (imageRows ?? []) as ReviewImageRow[]) {
    const list = imagesByReview.get(img.review_id) ?? [];
    list.push({ id: img.id, url: resolveImageUrl(img.storage_path) });
    imagesByReview.set(img.review_id, list);
  }

  const reviews: Review[] = rows.map((r) => ({
    id: r.id,
    productId: r.product_id,
    userId: r.user_id,
    rating: r.rating,
    comment: r.comment ?? '',
    createdAt: r.created_at,
    images: imagesByReview.get(r.id) ?? [],
  }));

  const average = rows.reduce((s, r) => s + r.rating, 0) / rows.length;
  return { reviews, stats: { average, count: rows.length } };
}

// Whether the given signed-in user has a delivered/collected purchase of
// this exact product — the one condition that unlocks the review form.
// Called only once the customer opens the Avis tab (see ProductPage).
export async function checkCanReview(productId: string, userId: string): Promise<boolean> {
  return hasVerifiedPurchase(productId, userId);
}

async function hasVerifiedPurchase(productId: string, customerId: string): Promise<boolean> {
  // Le serveur décide (livraison confirmée ou retrait déclaré). Tant que la
  // fonction n'existe pas en base, l'ancien calcul ci-dessous s'applique.
  const { data: received, error: receivedError } = await supabase.rpc('has_received_product', { p_product_id: productId });
  if (!receivedError) return received === true;
  if (!isRpcMissing(receivedError)) return false;
  const { data: orderRows } = await supabase.from('orders').select('id').eq('customer_id', customerId);
  const orderIds = (orderRows ?? []).map((o) => o.id as string);
  if (orderIds.length === 0) return false;
  const { data: shopRows } = await supabase.from('order_shops').select('id').in('order_id', orderIds).in('status', ['delivered', 'collected']);
  const orderShopIds = (shopRows ?? []).map((s) => s.id as string);
  if (orderShopIds.length === 0) return false;
  const { count } = await supabase.from('order_items').select('id', { count: 'exact', head: true }).in('order_shop_id', orderShopIds).eq('product_id', productId);
  return (count ?? 0) > 0;
}

export interface SubmitReviewInput {
  productId: string;
  rating: number;
  comment: string;
  photos: File[]; // up to 3 — enforced by the UI, not re-checked here
}

// One review per (product, user) — see the unique constraint. Submitting
// again just replaces the previous review's rating/comment/photos rather
// than creating a second one.
export async function submitReview(userId: string, input: SubmitReviewInput): Promise<{ error?: string }> {
  const { data: existing } = await supabase.from('reviews').select('id').eq('product_id', input.productId).eq('user_id', userId).maybeSingle();

  let reviewId: string;
  if (existing) {
    const { error } = await supabase.from('reviews').update({ rating: input.rating, comment: input.comment.trim() || null, updated_at: new Date().toISOString() }).eq('id', existing.id);
    if (error) return { error: error.message };
    reviewId = existing.id as string;
    // Only replace photos when new ones were actually picked — editing just
    // the rating/text (the common case) must never silently wipe photos
    // the customer already uploaded.
    if (input.photos.length > 0) {
      const { data: oldImages } = await supabase.from('review_images').select('storage_path').eq('review_id', reviewId);
      const oldPaths = (oldImages ?? []).map((r) => r.storage_path as string).filter(Boolean);
      await supabase.from('review_images').delete().eq('review_id', reviewId);
      if (oldPaths.length > 0) void supabase.storage.from(PRODUCT_IMAGES_BUCKET).remove(oldPaths);
    }
  } else {
    const { data, error } = await supabase.from('reviews').insert({ product_id: input.productId, user_id: userId, rating: input.rating, comment: input.comment.trim() || null }).select('id').single();
    // 42501 : le serveur réserve les avis aux clients ayant reçu le produit.
    if (error?.code === '42501') return { error: 'Seuls les clients ayant reçu ce produit peuvent laisser un avis.' };
    if (error || !data) return { error: error?.message ?? "Impossible d'enregistrer l'avis." };
    reviewId = data.id as string;
  }

  for (let i = 0; i < input.photos.slice(0, 3).length; i++) {
    const file = await reduceImageForUpload(input.photos[i], REVIEW_PHOTO_MAX_DIMENSION);
    const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg';
    const path = `reviews/${userId}/${reviewId}-${i}-${Date.now()}.${ext}`;
    const { error: uploadError } = await supabase.storage.from(PRODUCT_IMAGES_BUCKET).upload(path, file, { cacheControl: '31536000' });
    if (!uploadError) await supabase.from('review_images').insert({ review_id: reviewId, storage_path: path, sort_order: i });
  }

  return {};
}

/** Notes déjà données par ce client à ces produits (pour la notation depuis une commande). */
export async function fetchMyRatings(userId: string, productIds: string[]): Promise<Map<string, number>> {
  const ratings = new Map<string, number>();
  const ids = [...new Set(productIds)].filter(Boolean);
  if (ids.length === 0) return ratings;
  const { data, error } = await supabase.from('reviews').select('product_id, rating').eq('user_id', userId).in('product_id', ids);
  if (error || !data) return ratings;
  for (const row of data) ratings.set(row.product_id as string, Number(row.rating));
  return ratings;
}

/**
 * Note seule, en un geste (depuis la commande) : crée l'avis sans commentaire, ou change
 * seulement la note d'un avis existant — son commentaire et ses photos sont conservés.
 */
export async function rateProduct(userId: string, productId: string, rating: number): Promise<{ error?: string }> {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Note invalide.' };
  const { data: existing } = await supabase.from('reviews').select('id').eq('product_id', productId).eq('user_id', userId).maybeSingle();
  if (existing) {
    const { error } = await supabase.from('reviews').update({ rating, updated_at: new Date().toISOString() }).eq('id', existing.id);
    return error ? { error: "Impossible d'enregistrer la note. Réessayez." } : {};
  }
  const { error } = await supabase.from('reviews').insert({ product_id: productId, user_id: userId, rating, comment: null });
  if (error?.code === '42501') return { error: 'Vous pourrez noter cet article une fois reçu.' };
  return error ? { error: "Impossible d'enregistrer la note. Réessayez." } : {};
}

export async function deleteReview(reviewId: string): Promise<{ error?: string }> {
  const { data: images } = await supabase.from('review_images').select('storage_path').eq('review_id', reviewId);
  const paths = (images ?? []).map((r) => r.storage_path as string).filter(Boolean);
  const { error } = await supabase.from('reviews').delete().eq('id', reviewId);
  if (error) return { error: error.message };
  if (paths.length > 0) void supabase.storage.from(PRODUCT_IMAGES_BUCKET).remove(paths);
  return {};
}

// Customer-facing "Signaler cet avis" (public.review_reports) — mirrors
// shop_reports: never visible to the review's author, only to admins.
// Reporting never hides the review by itself; an admin reviews it
// separately (see AdminReviews).
export type ReviewReportReason = 'faux' | 'insulte' | 'hors-sujet' | 'autre';

export async function createReviewReport(reviewId: string, reason: ReviewReportReason, details: string): Promise<{ error?: string }> {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return { error: 'Connectez-vous pour signaler un avis.' };
  const { error } = await supabase.from('review_reports').insert({
    review_id: reviewId,
    reporter_id: userData.user.id,
    reason,
    details: details.trim() || null,
  });
  return error ? { error: error.message } : {};
}

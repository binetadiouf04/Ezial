import { quantityDiscounts } from '@/lib/quantityPriceCore';
import { isOverlayHistoryEntry } from '@/lib/useBackToClose';
import { normalizeStoredWaist, sameCartLine } from '@/lib/waistMeasure';
import { createContext, useContext, useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { getStaffSpace } from '@/lib/staffSpace';
import { scrollToTopNow } from '@/lib/scrollTop';
import { rememberBeforePush, startHistoryScroll, syncAfterPush } from '@/lib/historyScroll';
import { type Product } from '@/data/products';
import { registerSupabaseShops, type Shop } from '@/data/shops';
import { fetchActiveCatalogFromSupabase } from '@/lib/supabaseCatalog';
import { loadCatalogSnapshot, saveCatalogSnapshot } from '@/lib/catalogSnapshot';
import {
  signUpCustomer, signInCustomer, restoreCustomerSession, signOutCustomer, takeGuestCarryOver,
  updateCustomerProfile, requestCustomerPasswordReset, resendCustomerConfirmation, changeCustomerPassword,
  type CustomerProfile, type SignUpCustomerInput, type SignUpCustomerResult, type UpdateCustomerProfileInput,
} from '@/lib/supabaseCustomerAuth';
import { deleteMyAccount } from '@/lib/supabaseAccountDeletion';
import { packGuestState, mergeCartLines } from '@/lib/guestCarryOverCore';
import { trackCommerce } from '@/lib/tracking';
import { openGuestSession } from '@/lib/guestCheckout';
import { lineToTrackItem, productToTrackItem } from '@/lib/trackingItems';
import { fetchFavoriteIds, addFavorite, removeFavorite, mergeLocalFavoritesIntoAccount } from '@/lib/supabaseFavorites';
import { changesAccount } from '@/lib/accountSlotsBrowser';
import { fetchCustomerOrders } from '@/lib/supabaseCustomerOrders';
import { fetchReviewStatsForProducts } from '@/lib/supabaseReviews';
import {
  fetchCustomerAddresses, createCustomerAddress,
  updateCustomerAddress as updateCustomerAddressApi, deleteCustomerAddress as deleteCustomerAddressApi,
  setDefaultCustomerAddress as setDefaultCustomerAddressApi,
  type CustomerAddress, type CustomerAddressInput,
} from '@/lib/supabaseCustomerAddresses';
import { isRealCatalogId } from '@/data/products';

// productName: only ever set on a real, already-placed order's item (see
// supabaseCustomerOrders.ts), from order_items.product_name — the name
// snapshotted at purchase time. A cart line being actively built has no use
// for it (the live product is always resolved from catalogProducts there),
// but a past order's line must still render correctly even after its
// product is archived/removed from the catalog, which is exactly what this
// snapshot is for.
export interface CartItem {
  productId: string;
  shopId: string;
  quantity: number;
  variants: Record<string, string>;
  unitPrice?: number;
  variantId?: string;
  productName?: string;
  // Real order_items.id — only present once this item comes from a real
  // placed/fetched order (never for a cart line), needed to target a
  // claim/return at this exact line (see ClaimModal).
  orderItemId?: string;
  // Baya (Bijoux) : tour de taille du client en cm — une personnalisation de la
  // ligne, jamais une variante (aucun effet sur le prix ni le stock). Deux
  // lignes de mesures différentes ne fusionnent jamais (src/lib/waistMeasure.ts).
  waistCm?: number;
}
export interface SavedItem { productId: string; shopId: string; quantity: number; variants: Record<string, string>; unitPrice?: number; variantId?: string; waistCm?: number; }

export type ShopPrepStatus = 'preparing' | 'ready' | 'collected';
export type PickupStepStatus = 'preparing' | 'ready_for_pickup' | 'picked_up';
export type DeliveryStepStatus = 'confirmed' | 'preparing' | 'ready' | 'picked_up' | 'delivering' | 'delivered';

export interface DeliveryZone { id: string; label: string; fee: number; eta: string; }
export interface DeliveryPreference { type: 'none' | 'preferred'; date?: string; window?: string; }

export type Address = CustomerAddress;
export type { CustomerAddressInput };

export interface CustomerInfo {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  quartier: string;
  landmark: string;
}

export interface ShopFulfillment {
  shopId: string;
  // Real order_shops.id — needed to file a claim/return against this
  // exact shop-portion of the order (see ClaimModal). Absent only for an
  // order never backed by a real Supabase row.
  orderShopId?: string;
  type: 'delivery' | 'pickup';
  deliveryFee: number;
  zone?: DeliveryZone;
  pickupCode?: string;
  status: ShopPrepStatus;
  pickupStatus?: PickupStepStatus;
  // Part annulée par la boutique (order_shops.status = 'cancelled') : exclue du suivi, expliquée par `cancellations`.
  cancelled?: boolean;
}

// Annulation d'une part par la boutique (public.order_shop_cancellations, lecture réservée au client concerné).
export interface ShopCancellation {
  orderShopId: string;
  shopId: string;
  reason: 'out_of_stock' | 'item_unavailable' | 'other';
  note: string | null;
  cancelledAt: string;
  /** Le client avait déjà payé cette part : remboursement par Ezial. */
  wasPaid: boolean;
  partAmount: number;
  refundStatus: 'none' | 'to_refund' | 'refunded';
}

export interface Order {
  // The human-readable order number (e.g. "EZI-000123") — for a real
  // Supabase order this is orders.order_number, generated server-side by
  // create_order(), never locally. Used as the display/routing id exactly
  // like the old locally-generated id was, so every page that already
  // reads order.id keeps working unchanged.
  id: string;
  // Real Supabase orders.id (uuid) — absent for anything not yet backed
  // by a real order. Not read by any page today; kept for future use
  // (e.g. re-fetching the order) without another shape change.
  supabaseOrderId?: string;
  date: string;
  customer: { firstName: string; lastName: string; phone: string; email?: string; quartier: string; landmark?: string; instructions?: string; address?: string };
  items: CartItem[];
  subtotal: number;
  // Amount already deducted from `subtotal` (per-item promo + promo code
  // combined, exactly as create_order() computes it) — `subtotal` here is
  // always the pre-discount sum, so this is what makes "Produits" and the
  // real per-item prices reconcile instead of silently disagreeing.
  discount: number;
  delivery: number;
  // Livraison offerte par une campagne Ezial (déjà déduite de `total`) ; `delivery` reste le montant initial.
  deliveryDiscount?: number;
  // Livraison urgente (orders.urgent_fee, fixé par create_order) : déjà compris dans total ; 0 ou absent sinon.
  urgentFee?: number;
  total: number;
  shopFulfillments: ShopFulfillment[];
  preference?: DeliveryPreference;
  payment: string;
  status: DeliveryStepStatus;
  // Paiement réel (orders.payment_status). Absent pour une commande pas encore relue.
  paymentStatus?: 'pending' | 'paid' | 'failed' | 'refunded';
  // Commande Orange Money à payer en ligne avant toute préparation
  // (orders.payment_required) et sa fenêtre de paiement.
  paymentRequired?: boolean;
  paymentDeadline?: string | null;
  paymentGraceUntil?: string | null;
  // orders.status brut (« cancelled » n'existe pas dans DeliveryStepStatus).
  orderStatus?: string;
  // Parts annulées par leur boutique (absent tant que la migration vendeur-annulation n'est pas en production).
  cancellations?: ShopCancellation[];
}

interface AppState {
  route: string;
  /** replace : la page courante est remplacée dans l'historique (le bouton « Retour » n'y revient pas). */
  navigate: (route: string, options?: { replace?: boolean }) => void;
  // « Retour » cohérent sur tout le site : revient à la page précédente du
  // site quand il y en a une (le client retrouve exactement où il était),
  // sinon va vers `fallback` (accueil par défaut) — par exemple après être
  // arrivé directement depuis un moteur de recherche.
  goBack: (fallback?: string) => void;
  canGoBack: boolean;
  // Real Supabase catalog merged with the still-temporary mock catalog —
  // fetched once here (not per-page) so Home, Promotions, Tendances,
  // Sélection personnalisée and the shops listing all see the same real
  // products/shops instead of each re-fetching independently.
  catalogProducts: Product[]; catalogShops: Shop[];
  // True until the first Supabase catalog fetch settles (success or
  // failure) — lets a page show a loader instead of painting anything
  // (demo or real) before the real answer is known. False forever after
  // that first settle, so it's a one-shot "initial load" flag, not a
  // per-navigation one.
  catalogLoading: boolean;
  favorites: string[]; toggleFavorite: (productId: string) => void; isFavorite: (productId: string) => boolean;
  cart: CartItem[]; addToCart: (item: CartItem) => void; removeFromCart: (index: number) => void;
  updateQuantity: (index: number, quantity: number, min?: number) => void; updateWaist: (index: number, waistCm: number) => void; clearCart: () => void;
  saveForLater: (index: number) => void; moveToCart: (index: number) => void; removeFromSaved: (index: number) => void;
  savedItems: SavedItem[];
  cartCount: number; cartSubtotal: number; /** Remise des prix par quantité, déjà retirée de cartSubtotal. */ cartLotDiscount: number;
  cartOpen: boolean; setCartOpen: (open: boolean) => void;
  categoryDrawerOpen: boolean; setCategoryDrawerOpen: (open: boolean) => void;
  orders: Order[]; addOrder: (order: Order) => void;
  /** Met à jour une commande déjà chargée (par exemple son statut de paiement). */
  patchOrder: (orderNumber: string, patch: Partial<Order>) => void;
  addresses: Address[];
  addAddress: (input: CustomerAddressInput, makeDefault?: boolean) => Promise<{ error?: string }>;
  updateAddress: (id: string, input: CustomerAddressInput) => Promise<{ error?: string }>;
  deleteAddress: (id: string) => Promise<{ error?: string }>;
  setDefaultAddress: (id: string) => Promise<{ error?: string }>;
  customerInfo: CustomerInfo; updateCustomerInfo: (info: CustomerInfo) => void;
  // Real customer auth (Supabase) — null while signed out or while the
  // initial session check (authLoading) hasn't resolved yet. A signed-out
  // visitor can still browse and fill a cart; ordering requires an account
  // (CheckoutPage gates on this, and create_order() refuses anonymous
  // callers server-side), as do "Mon compte" and its order tracking.
  customerUser: CustomerProfile | null;
  ordersLoaded: boolean;
  authLoading: boolean;
  signUpCustomerAccount: (input: SignUpCustomerInput) => Promise<{ status: 'confirmed' | 'pending_confirmation' } | { error: string; code?: 'email_taken' }>;
  signInCustomerAccount: (email: string, password: string) => Promise<{ error?: string; code?: 'unconfirmed' }>;
  startGuestCheckout: (input: { firstName: string; lastName: string; phone: string }) => Promise<{ error?: string }>;
  signOutCustomerAccount: () => void;
  updateCustomerAccount: (input: UpdateCustomerProfileInput) => Promise<{ error?: string; emailConfirmationSent?: boolean }>;
  requestPasswordReset: (email: string) => Promise<{ error?: string }>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ error?: string }>;
  resendConfirmationEmail: (email: string) => Promise<{ error?: string }>;
  deleteCustomerAccount: () => Promise<{ error?: string }>;
}

const AppContext = createContext<AppState | null>(null);
export function useApp(): AppState { const ctx = useContext(AppContext); if (!ctx) throw new Error('useApp must be used within AppProvider'); return ctx; }

// In-app navigation now uses the real path (History API — see navigate()
// below), not a "#" hash, so the pathname itself IS the route on every
// load: a visitor landing directly on /produit/:id/, /boutique/:id/, a
// search-engine crawler following a link, or a plain refresh, all resolve
// the same way. An old "#/produit/xxx"-style link (a bookmark or a link
// shared before this migration) is rewritten once, in place, to its real
// path via replaceState — so it still works, and never leaves a stray
// hash in the address bar going forward.
function getInitialRoute(): string {
  // admin.ezial.net / livreur.ezial.net : aucune page de la marketplace, la
  // racine (et tout autre chemin) ouvre directement l'espace réservé.
  if (getStaffSpace()) {
    const path = window.location.pathname.replace(/\/+$/, '');
    if (path !== '/pro' && !path.startsWith('/pro/')) {
      window.history.replaceState(null, '', '/pro' + window.location.search);
      return '/pro' + window.location.search;
    }
  }
  const legacyHash = window.location.hash.replace(/^#/, '');
  if (legacyHash) {
    // Un ancien lien « #//x » ou « #/\x » n'est pas un chemin du site :
    // replaceState le refuserait (page blanche). On retombe sur l'accueil.
    const candidate = legacyHash.startsWith('/') ? legacyHash : `/${legacyHash}`;
    const clean = /^\/(?![/\\])/.test(candidate) ? candidate : '/';
    try { window.history.replaceState(null, '', clean); } catch { return '/'; }
    return clean;
  }
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return path + window.location.search;
}

// Anonymous cart persistence — survives refresh/tab close so a visitor
// never loses their cart just by closing the browser. Never fails loudly:
// a blocked/unavailable localStorage (private browsing, quota, etc.) just
// means the cart doesn't survive a refresh, not a crash.
const CART_STORAGE_KEY = 'ezial-cart-v1';

// The route a customer was actually browsing right before going to sign
// up/log in (never /profil itself, never a checkout/order page — nothing
// that would be confusing or wrong to land back on with a brand-new
// session) — read once and cleared by AuthConfirmPage so a confirmed
// customer returns to what they were looking at instead of always just
// the homepage. localStorage (not sessionStorage) on purpose: the
// confirmation link is routinely opened in a new tab from a mail app,
// which sessionStorage wouldn't carry over to on the same device/browser.
const LAST_BROWSE_ROUTE_KEY = 'ezial-last-browse-route';
const NEVER_RESTORE_ROUTE_PREFIXES = ['/profil', '/checkout', '/commande', '/pro'];

// Rang de la page courante dans l'historique du site (0 = première page
// ouverte dans cet onglet) : sert au bouton « Retour » à savoir s'il existe
// une page précédente du site, sans jamais quitter Ezial par erreur.
function currentHistoryIndex(): number {
  const state = window.history.state as { ezialIdx?: number } | null;
  return typeof state?.ezialIdx === 'number' ? state.ezialIdx : 0;
}

// Nouvelle page dans l'historique. Si l'entrée courante est l'étape d'un menu
// ou d'une fenêtre ouverte (useBackToClose), elle est remplacée au lieu d'être
// empilée : un seul « retour » ramène ensuite à la page d'où le menu a été ouvert.
function pushPage(route: string): void {
  const state = { ezialIdx: currentHistoryIndex() + 1 };
  if (isOverlayHistoryEntry()) window.history.replaceState(state, '', route);
  else window.history.pushState(state, '', route);
}

// Generic escape hatch for a plain click handler with no access to
// useApp()'s navigate (e.g. "retour au marketplace" buttons rendered deep
// inside Ezial Pro's own tree) — mirrors exactly what the browser's own
// Back/Forward buttons do, which the popstate listener above (and
// ProContext's own) already picks up, so `route` state stays in sync.
export function navigateTo(route: string): void {
  rememberBeforePush();
  pushPage(route);
  syncAfterPush();
  window.dispatchEvent(new PopStateEvent('popstate'));
}

// Explicit override of the route above, for the one case where landing
// back on a normally-excluded page IS the point: a customer who signs up
// from the checkout (an account is required to order) returns straight to
// /checkout once their email is confirmed, cart intact (localStorage).
// Any later browsing overwrites it as usual, via the route effect below.
export function rememberResumeRoute(route: string): void {
  try { localStorage.setItem(LAST_BROWSE_ROUTE_KEY, route); } catch { /* best-effort */ }
}

export function consumeLastBrowseRoute(): string | null {
  try {
    const value = localStorage.getItem(LAST_BROWSE_ROUTE_KEY);
    localStorage.removeItem(LAST_BROWSE_ROUTE_KEY);
    return value;
  } catch {
    return null;
  }
}

// Panier et favoris laissés à la création du compte (voir guestCarryOverCore.ts) : ajoutés au panier de cet appareil et aux
// favoris du compte, avant que la liste des favoris ne soit relue. Sans effet s'il n'y a rien.
async function applyGuestCarryOver(profileId: string, setCartState: (fn: (prev: CartItem[]) => CartItem[]) => void): Promise<void> {
  const carry = await takeGuestCarryOver();
  if (!carry) return;
  if (carry.cart.length > 0) setCartState((prev) => mergeCartLines(prev, carry.cart as CartItem[]));
  if (carry.favorites.length > 0) await mergeLocalFavoritesIntoAccount(profileId, carry.favorites);
}

// Articles « gardés pour plus tard » : conservés comme le panier (avant, ils disparaissaient en rechargeant la page).
const SAVED_STORAGE_KEY = 'ezial-saved-v1';

function loadStoredCart(key = CART_STORAGE_KEY): CartItem[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Mesure d'une ligne Baya : conservée si valide, sinon retirée (la ligne
    // reste dans le panier, mais la mesure sera redemandée avant la commande).
    return parsed.map((item: CartItem) => {
      const { waistCm, ...rest } = item;
      const valid = normalizeStoredWaist(waistCm);
      return valid === undefined ? rest : { ...rest, waistCm: valid };
    });
  } catch {
    return [];
  }
}

function persistCart(cart: CartItem[]): void {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Ignore — the cart still works for the current session, it just won't
    // survive a refresh.
  }
}

// Guest (signed-out) favorites — same survives-refresh treatment as the
// cart. A signed-in customer's favorites live in Supabase instead (see
// supabaseFavorites.ts); this local copy is only ever the source of truth
// while signed out, and is merged into the account (never overwritten) the
// moment the visitor signs in or signs up.
const FAVORITES_STORAGE_KEY = 'ezial-favorites-v1';

function loadStoredFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistFavorites(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore — favorites still work for the current session.
  }
}

export const deliveryZones: DeliveryZone[] = [
  // Zone 1 — central Dakar (2 000 FCFA)
  { id: 'plateau', label: 'Plateau', fee: 2000, eta: '4–48 h' },
  { id: 'medina', label: 'Médina', fee: 2000, eta: '4–48 h' },
  { id: 'gueule-tapee', label: 'Gueule Tapée', fee: 2000, eta: '4–48 h' },
  { id: 'fass', label: 'Fass', fee: 2000, eta: '4–48 h' },
  { id: 'colobane', label: 'Colobane', fee: 2000, eta: '4–48 h' },
  { id: 'hlm', label: 'HLM', fee: 2000, eta: '4–48 h' },
  { id: 'grand-dakar', label: 'Grand Dakar', fee: 2000, eta: '4–48 h' },
  // Zone 2 — mid-distance (2 500 FCFA)
  { id: 'liberte1', label: 'Liberté 1', fee: 2500, eta: '4–48 h' },
  { id: 'liberte2', label: 'Liberté 2', fee: 2500, eta: '4–48 h' },
  { id: 'liberte3', label: 'Liberté 3', fee: 2500, eta: '4–48 h' },
  { id: 'liberte4', label: 'Liberté 4', fee: 2500, eta: '4–48 h' },
  { id: 'liberte5', label: 'Liberté 5', fee: 2500, eta: '4–48 h' },
  { id: 'liberte6', label: 'Liberté 6', fee: 2500, eta: '4–48 h' },
  { id: 'sicap-baobab', label: 'Sicap Baobab', fee: 2500, eta: '4–48 h' },
  { id: 'sicap-amitie', label: 'Sicap Amitié', fee: 2500, eta: '4–48 h' },
  { id: 'pointe', label: 'Point E', fee: 2500, eta: '4–48 h' },
  { id: 'fann', label: 'Fann', fee: 2500, eta: '4–48 h' },
  { id: 'mermoz', label: 'Mermoz', fee: 2500, eta: '4–48 h' },
  { id: 'sacrecoeur1', label: 'Sacré-Cœur 1', fee: 2500, eta: '4–48 h' },
  { id: 'sacrecoeur2', label: 'Sacré-Cœur 2', fee: 2500, eta: '4–48 h' },
  { id: 'sacrecoeur3', label: 'Sacré-Cœur 3', fee: 2500, eta: '4–48 h' },
  { id: 'cite-mixta', label: 'Cité Mixta', fee: 2500, eta: '4–48 h' },
  { id: 'patte-doie', label: "Patte d'Oie", fee: 2500, eta: '4–48 h' },
  // Zone 3 — coastal / further (3 000 FCFA)
  { id: 'ouakam', label: 'Ouakam', fee: 3000, eta: '4–48 h' },
  { id: 'mamelles', label: 'Mamelles', fee: 3000, eta: '4–48 h' },
  { id: 'almadies', label: 'Almadies', fee: 3000, eta: '4–48 h' },
  { id: 'ngor', label: 'Ngor', fee: 3000, eta: '4–48 h' },
  { id: 'yoff', label: 'Yoff', fee: 3000, eta: '4–48 h' },
  { id: 'ouest-foire', label: 'Ouest Foire', fee: 3000, eta: '4–48 h' },
  { id: 'nord-foire', label: 'Nord Foire', fee: 3000, eta: '4–48 h' },
  { id: 'sud-foire', label: 'Sud Foire', fee: 3000, eta: '4–48 h' },
  { id: 'camberene', label: 'Cambérène', fee: 3000, eta: '4–48 h' },
  { id: 'hann-maristes', label: 'Hann Maristes', fee: 3000, eta: '4–48 h' },
  // Zone 4 — suburbs (3 500 FCFA)
  { id: 'parcelles', label: 'Parcelles Assainies', fee: 3500, eta: '48–72 h' },
  { id: 'grand-yoff', label: 'Grand Yoff', fee: 3500, eta: '48–72 h' },
  // Zone 5 — greater Dakar (4 000 FCFA)
  { id: 'pikine', label: 'Pikine', fee: 4000, eta: '48–72 h' },
  { id: 'guediawaye', label: 'Guédiawaye', fee: 4000, eta: '48–72 h' },
  { id: 'thiaroye', label: 'Thiaroye', fee: 4000, eta: '48–72 h' },
  // Zone 6 — distant (5 000 FCFA)
  { id: 'keur-massar', label: 'Keur Massar', fee: 5000, eta: '48–72 h' },
  { id: 'rufisque', label: 'Rufisque', fee: 5000, eta: '48–72 h' },
  { id: 'mbao', label: 'Mbao', fee: 5000, eta: '48–72 h' },
];

export const quartierToZone: Record<string, DeliveryZone> = deliveryZones.reduce(
  (acc, z) => ({ ...acc, [z.label]: z }),
  {} as Record<string, DeliveryZone>,
);

export const quartiers = Object.keys(quartierToZone);

// Pas de livraison le matin : première heure à 13h, en livraison normale comme urgente (demande de la personne, 30 déc. 2026).
export const deliveryWindows = ['13h–15h', '15h–18h', '18h–20h'];

const defaultCustomerInfo: CustomerInfo = {
  firstName: 'Bineta',
  lastName: 'Diouf',
  phone: '+221 77 123 45 67',
  email: 'bineta.diouf@example.com',
  quartier: 'Yoff',
  landmark: "Près de la route de l'aéroport, porte bleue",
};

// Launch gate, now lifted — every approved (status = 'active') shop shows
// publicly, not just the official Ezial shop. See git history for the
// original "official shop only" soft-launch period this replaces; the
// underlying approval workflow (products.status/shops.status, already
// filtered to 'active' by fetchActiveCatalogFromSupabase) is unchanged —
// this only decides which of those active shops are public.
const PUBLIC_CATALOG_OFFICIAL_SHOP_ONLY = false;

function publicShopsFrom(supabaseShops: Shop[]): Shop[] {
  // Real boutiques only — never falls back to the old demo catalog. A
  // genuinely empty result renders the existing "Aucun produit trouvé."
  // empty state (see HomeProductPreview) instead of fake shops.
  return PUBLIC_CATALOG_OFFICIAL_SHOP_ONLY ? supabaseShops.filter((s) => s.isOfficial) : supabaseShops;
}

function publicProductsFrom(supabaseProducts: Product[], publicShops: Shop[]): Product[] {
  const publicShopIds = new Set(publicShops.map((s) => s.id));
  return supabaseProducts.filter((p) => publicShopIds.has(p.shopId));
}

// Catalogue affiché dès le premier rendu : la copie du dernier chargement réel.
function readInitialCatalog(): { shops: Shop[]; products: Product[] } | null {
  const snapshot = loadCatalogSnapshot();
  if (!snapshot) return null;
  registerSupabaseShops(snapshot.shops);
  const shops = publicShopsFrom(snapshot.shops);
  return { shops, products: publicProductsFrom(snapshot.products, shops) };
}

// Merges a real Supabase order-history fetch into whatever's already in
// local state (e.g. an order just placed this same session, via addOrder,
// slightly ahead of the fetch) — the fetched copy always wins for any id
// both sides share, since it reflects the real, current Supabase state.
function mergeOrders(prev: Order[], fetched: Order[]): Order[] {
  const fetchedIds = new Set(fetched.map((o) => o.id));
  const localOnly = prev.filter((o) => !fetchedIds.has(o.id));
  return [...localOnly, ...fetched].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState(getInitialRoute());
  // Starts empty, never the demo catalog: painting the demo catalog first
  // and swapping it for the real one once Supabase answers is exactly what
  // made stale/fake products flash on a first visit before the real fetch
  // resolved. catalogLoading below gates what a page shows in the meantime
  // (a loader, not this empty array) — the demo catalog is only ever used
  // as a genuine last-resort fallback (see publicShopsFrom/publicProductsFrom
  // and the fetch failure handler below), never as an initial placeholder.
  //
  // Exception : la copie du DERNIER catalogue réel (catalogSnapshot.ts), s'il
  // existe, est affichée tout de suite à la place du chargeur, puis remplacée
  // par la liste à jour dès qu'elle arrive. Données réelles, jamais de démo.
  const [initialCatalog] = useState(readInitialCatalog);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>(initialCatalog?.products ?? []);
  // Dernières valeurs lues par les événements de suivi (évite de relancer les fonctions à chaque changement).
  const trackRefs = useRef<{ cart: CartItem[]; catalog: Product[]; favorites: string[] }>({ cart: [], catalog: [], favorites: [] });
  trackRefs.current.catalog = catalogProducts;
  const [catalogShops, setCatalogShops] = useState<Shop[]>(initialCatalog?.shops ?? []);
  const [catalogLoading, setCatalogLoading] = useState(!initialCatalog);
  // Vrai une fois la liste À JOUR reçue (ou en échec) : tant que seule la copie
  // locale est affichée, le panier n'est jamais nettoyé d'après elle.
  const [catalogFresh, setCatalogFresh] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(loadStoredFavorites);
  const [cart, setCart] = useState<CartItem[]>(() => loadStoredCart());
  trackRefs.current.cart = cart; trackRefs.current.favorites = favorites;
  const [savedItems, setSavedItems] = useState<SavedItem[]>(() => loadStoredCart(SAVED_STORAGE_KEY));
  const [cartOpen, setCartOpen] = useState(false);
  const [categoryDrawerOpen, setCategoryDrawerOpen] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  // Vrai une fois les commandes du compte lues : évite d'annoncer « introuvable » pendant le chargement.
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [customerInfo, setCustomerInfo] = useState<CustomerInfo>(defaultCustomerInfo);
  const [customerUser, setCustomerUser] = useState<CustomerProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const routeRef = useRef(route);
  routeRef.current = route;

  // Défilement mémorisé par page : un retour (bouton de l'application ou du navigateur) retrouve la même place.
  useEffect(() => { startHistoryScroll(); }, []);

  useEffect(() => {
    const onPop = () => {
      const next = (window.location.pathname.replace(/\/+$/, '') || '/') + window.location.search;
      if (changesAccount(routeRef.current, next)) { window.location.reload(); return; }
      setRoute(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (NEVER_RESTORE_ROUTE_PREFIXES.some((p) => route.startsWith(p))) return;
    try { localStorage.setItem(LAST_BROWSE_ROUTE_KEY, route); } catch { /* best-effort */ }
  }, [route]);

  useEffect(() => { persistCart(cart); }, [cart]);
  useEffect(() => { try { localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedItems)); } catch { /* sans stockage */ } }, [savedItems]);

  // Guest favorites persist locally; once signed in, Supabase is the source
  // of truth instead (see the sign-in/sign-up handlers below), so writing
  // the fetched list back to localStorage here would be redundant, never
  // harmful — kept simple by just always mirroring current state.
  useEffect(() => { if (!customerUser) persistFavorites(favorites); }, [favorites, customerUser]);

  // Session restore on load — never trusts anything cached locally alone;
  // restoreCustomerSession() re-validates the real Supabase session and
  // re-fetches the profile row every time, exactly like the seller/admin
  // session restores already do.
  useEffect(() => {
    let cancelled = false;
    restoreCustomerSession().then(async (profile) => {
      if (cancelled) return;
      setCustomerUser(profile);
      setAuthLoading(false);
      if (profile) {
        await applyGuestCarryOver(profile.id, setCart);
        const [favIds, realOrders, realAddresses] = await Promise.all([fetchFavoriteIds(profile.id), fetchCustomerOrders(profile.id), fetchCustomerAddresses(profile.id)]);
        if (cancelled) return;
        setFavorites(favIds);
        setOrders((prev) => mergeOrders(prev, realOrders));
        setOrdersLoaded(true);
        setAddresses(realAddresses);
      }
    }).catch(() => { if (!cancelled) setAuthLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchActiveCatalogFromSupabase()
      .then((result) => {
        if (cancelled) return;
        // Use whatever came back even if `errors` isn't empty —
        // fetchActiveCatalogFromSupabase already documents its errors as
        // non-fatal (e.g. only the product_images or product_variants
        // query failed), and publicShopsFrom/publicProductsFrom are safe
        // with a partial or empty Supabase array (they fall back to the
        // demo catalog only when the real one is genuinely empty). Gating
        // this behind zero errors would discard good shop/product data over
        // a single unrelated sub-query hiccup.
        //
        // registerSupabaseShops keeps every real shop resolvable by id
        // (a seller viewing their own shop, an admin, a direct link) — the
        // official-only gate below only decides what's publicly *listed*.
        // Lecture en échec sans aucun produit alors qu'une copie existe : on
        // garde la copie affichée plutôt que de la vider.
        if (result.errors.length > 0 && result.products.length === 0 && initialCatalog) {
          setCatalogLoading(false);
          return;
        }
        registerSupabaseShops(result.shops);
        const publicShops = publicShopsFrom(result.shops);
        const publicProducts = publicProductsFrom(result.products, publicShops);
        setCatalogProducts(publicProducts);
        setCatalogShops(publicShops);
        if (result.errors.length === 0) saveCatalogSnapshot({ shops: result.shops, products: result.products });

        // Real review stats enrich the (already-rendered) catalog in a
        // second pass — never blocks the initial catalog paint, and a
        // mock demo product (non-uuid id) is never queried for reviews.
        const realIds = publicProducts.map((p) => p.id).filter(isRealCatalogId);
        if (realIds.length > 0) {
          fetchReviewStatsForProducts(realIds).then((stats) => {
            if (cancelled || stats.size === 0) return;
            setCatalogProducts((prev) => prev.map((p) => {
              const s = stats.get(p.id);
              return s ? { ...p, rating: s.average, reviewCount: s.count } : p;
            }));
            // La copie locale garde les notes : pas de scintillement au retour.
            if (result.errors.length === 0) {
              saveCatalogSnapshot({
                shops: result.shops,
                products: result.products.map((p) => { const s = stats.get(p.id); return s ? { ...p, rating: s.average, reviewCount: s.count } : p; }),
              });
            }
          });
        }
        setCatalogLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        // Fetch itself failed unexpectedly — stays empty (the existing
        // "Aucun produit trouvé." empty state) rather than ever painting
        // the old demo catalog as if it were real marketplace content.
        setCatalogLoading(false);
      })
      .finally(() => { if (!cancelled) setCatalogFresh(true); });
    return () => { cancelled = true; };
  }, []);

  // A cart item whose product no longer resolves in the real catalog (sold
  // out of the catalog entirely, deactivated, deleted) was previously only
  // ever hidden from CartPage's own rendering (`if (!product) return null`)
  // — it stayed in `cart`/localStorage forever, still counted by the header
  // badge, making the cart look non-empty while showing nothing. Pruning it
  // here once the real catalog is loaded keeps the badge and the page in
  // sync, and also applies if a product is deactivated later mid-session.
  useEffect(() => {
    if (catalogLoading || !catalogFresh) return;
    setCart((prev) => {
      const pruned = prev.filter((item) => catalogProducts.some((p) => p.id === item.productId));
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [catalogLoading, catalogFresh, catalogProducts]);

  const navigate = useCallback((r: string, options?: { replace?: boolean }) => {
    // Boutique et compte cliente ouverts séparément : la page est relue avec le bon compte.
    if (changesAccount(window.location.pathname, r)) { window.location.assign(r); return; }
    if (options?.replace === true) {
      window.history.replaceState({ ezialIdx: currentHistoryIndex() }, '', r);
    } else {
      rememberBeforePush();
      pushPage(r);
    }
    syncAfterPush();
    setRoute(r);
    setCategoryDrawerOpen(false);
    scrollToTopNow();
  }, []);

  // Relu à chaque rendu : le fournisseur se rend de nouveau à chaque changement de page.
  const canGoBack = currentHistoryIndex() > 0;
  const goBack = useCallback((fallback = '/') => {
    if (currentHistoryIndex() > 0) {
      window.history.back();
      setCategoryDrawerOpen(false);
    } else {
      navigate(fallback);
    }
  }, [navigate]);

  const toggleFavorite = useCallback((productId: string) => {
    // Seul l'AJOUT d'un favori est un événement de suivi (jamais le retrait).
    if (!trackRefs.current.favorites.includes(productId)) {
      const p = trackRefs.current.catalog.find((c) => c.id === productId);
      if (p) trackCommerce({ type: 'add_to_wishlist', item: productToTrackItem(p) });
    }
    setFavorites((prev) => {
      const isRemoving = prev.includes(productId);
      const next = isRemoving ? prev.filter((id) => id !== productId) : [...prev, productId];
      // Optimistic locally; the Supabase write below never blocks the UI
      // and its own failure is non-fatal (the toggle just won't survive a
      // refresh for that one product, exactly like a failed cart write).
      if (customerUser) {
        if (isRemoving) void removeFavorite(customerUser.id, productId);
        else void addFavorite(customerUser.id, productId);
      }
      return next;
    });
  }, [customerUser]);
  const isFavorite = useCallback((productId: string) => favorites.includes(productId), [favorites]);

  const signUpCustomerAccount = useCallback(async (input: SignUpCustomerInput): Promise<{ status: 'confirmed' | 'pending_confirmation' } | { error: string; code?: 'email_taken' }> => {
    const result: SignUpCustomerResult = await signUpCustomer({ ...input, guestState: packGuestState(cart, favorites) });
    if ('error' in result) return { error: result.error, code: result.code };
    trackCommerce({ type: 'sign_up', method: 'email' }); // compte créé (même si l'e-mail reste à confirmer)
    if (result.status === 'pending_confirmation') return { status: 'pending_confirmation' };
    setCustomerUser(result.profile);
    await applyGuestCarryOver(result.profile.id, setCart);
    await mergeLocalFavoritesIntoAccount(result.profile.id, favorites);
    const [favIds, realOrders, realAddresses] = await Promise.all([fetchFavoriteIds(result.profile.id), fetchCustomerOrders(result.profile.id), fetchCustomerAddresses(result.profile.id)]);
    setFavorites(favIds);
    setOrders((prev) => mergeOrders(prev, realOrders));
    setOrdersLoaded(true);
    setAddresses(realAddresses);
    return { status: 'confirmed' };
  }, [favorites, cart]);

  const signInCustomerAccount = useCallback(async (email: string, password: string): Promise<{ error?: string; code?: 'unconfirmed' }> => {
    const result = await signInCustomer(email, password);
    if ('error' in result) return { error: result.error, code: result.code };
    trackCommerce({ type: 'login', method: 'email' });
    setCustomerUser(result);
    await applyGuestCarryOver(result.id, setCart);
    await mergeLocalFavoritesIntoAccount(result.id, favorites);
    const [favIds, realOrders, realAddresses] = await Promise.all([fetchFavoriteIds(result.id), fetchCustomerOrders(result.id), fetchCustomerAddresses(result.id)]);
    setFavorites(favIds);
    setOrders((prev) => mergeOrders(prev, realOrders));
    setOrdersLoaded(true);
    setAddresses(realAddresses);
    return {};
  }, [favorites]);

  // Commande sans compte : ouvre une session propre à cet appareil ; panier et favoris restent en place.
  const startGuestCheckout = useCallback(async (input: { firstName: string; lastName: string; phone: string }): Promise<{ error?: string }> => {
    const opened = await openGuestSession(input);
    if (opened.error) return opened;
    const profile = await restoreCustomerSession();
    if (!profile) return { error: 'Connexion impossible. Réessayez, ou connectez-vous.' };
    setCustomerUser(profile);
    setOrdersLoaded(true);
    void mergeLocalFavoritesIntoAccount(profile.id, favorites);
    return {};
  }, [favorites]);

  const signOutCustomerAccount = useCallback(() => {
    setCustomerUser(null);
    setFavorites(loadStoredFavorites());
    setOrders([]);
    setOrdersLoaded(false);
    setAddresses([]);
    // Le brouillon de commande (nom, téléphone, e-mail, quartier) ne reste
    // pas sur l'appareil après la déconnexion.
    try { localStorage.removeItem('ezial-checkout-draft-v1'); localStorage.removeItem('ezial-guest-claim-v1'); } catch { /* best-effort */ }
    void signOutCustomer();
  }, []);

  const updateCustomerAccount = useCallback(async (input: UpdateCustomerProfileInput): Promise<{ error?: string; emailConfirmationSent?: boolean }> => {
    if (!customerUser) return { error: 'Non connecté.' };
    const result = await updateCustomerProfile(customerUser.id, input, customerUser.email);
    if (result.error) return result;
    // The email shown here stays the CONFIRMED one when a change is still
    // pending confirmation — updateCustomerProfile already wrote that same
    // (unchanged) value back to customer_profiles for exactly this reason.
    const nextEmail = result.emailConfirmationSent ? customerUser.email : (input.email.trim() || null);
    setCustomerUser({ ...customerUser, firstName: input.firstName.trim(), lastName: input.lastName.trim(), phone: input.phone.trim() || null, email: nextEmail, quartier: input.quartier || null, landmark: input.landmark.trim() || null });
    return { emailConfirmationSent: result.emailConfirmationSent };
  }, [customerUser]);

  const requestPasswordReset = useCallback(async (email: string) => requestCustomerPasswordReset(email), []);
  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    if (!customerUser?.email) return { error: 'Aucune adresse email associée à ce compte.' };
    return changeCustomerPassword(customerUser.email, currentPassword, newPassword);
  }, [customerUser]);
  const resendConfirmationEmail = useCallback(async (email: string) => resendCustomerConfirmation(email), []);

  const deleteCustomerAccount = useCallback(async (): Promise<{ error?: string }> => {
    if (!customerUser) return { error: 'Non connecté.' };
    const result = await deleteMyAccount();
    if (result.error) return result;
    setCustomerUser(null);
    setFavorites(loadStoredFavorites());
    setOrders([]);
    setOrdersLoaded(false);
    setAddresses([]);
    return {};
  }, [customerUser]);

  // Never opens CartDrawer and never navigates — only the cart badge count
  // should visibly react. "Acheter maintenant" calls this then navigates to
  // checkout itself; a plain "Ajouter au panier" click does nothing more.
  const addToCart = useCallback((item: CartItem) => {
    trackCommerce({ type: 'add_to_cart', item: lineToTrackItem(item, trackRefs.current.catalog) });
    setCart((prev) => {
      const idx = prev.findIndex((i) => sameCartLine(i, item));
      if (idx >= 0) { const next = [...prev]; next[idx] = { ...next[idx], quantity: next[idx].quantity + item.quantity }; return next; }
      return [...prev, item];
    });
  }, []);

  const removeFromCart = useCallback((index: number) => {
    const line = trackRefs.current.cart[index];
    if (line) trackCommerce({ type: 'remove_from_cart', item: lineToTrackItem(line, trackRefs.current.catalog) });
    setCart((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // min defaults to 1 (every non-Tissus category) — a Tissus cart line sold
  // au mètre/kilogramme passes 0.5 here (see fabricQuantityRules), the one
  // case where a quantity below 1 is valid.
  const updateQuantity = useCallback((index: number, quantity: number, min = 1) =>
    setCart((prev) => prev.map((item, i) => i === index ? { ...item, quantity: Math.max(min, quantity) } : item)), []);

  // Modification de la mesure d'une ligne Baya avant la commande. La ligne
  // garde sa place : aucune fusion automatique, même si une autre ligne a la
  // même mesure.
  const updateWaist = useCallback((index: number, waistCm: number) => {
    const valid = normalizeStoredWaist(waistCm);
    if (valid === undefined) return;
    setCart((prev) => prev.map((item, i) => (i === index ? { ...item, waistCm: valid } : item)));
  }, []);

  const clearCart = useCallback(() => setCart([]), []);

  const saveForLater = useCallback((index: number) => {
    setCart((prev) => {
      const item = prev[index];
      if (!item) return prev;
      setSavedItems((s) => [...s, { productId: item.productId, shopId: item.shopId, quantity: item.quantity, variants: item.variants, variantId: item.variantId, waistCm: item.waistCm }]);
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const moveToCart = useCallback((index: number) => {
    setSavedItems((prev) => {
      const item = prev[index];
      if (!item) return prev;
      setCart((c) => {
        const idx = c.findIndex((i) => sameCartLine(i, item));
        if (idx >= 0) { const next = [...c]; next[idx] = { ...next[idx], quantity: next[idx].quantity + item.quantity }; return next; }
        return [...c, { productId: item.productId, shopId: item.shopId, quantity: item.quantity, variants: item.variants, unitPrice: item.unitPrice, variantId: item.variantId, waistCm: item.waistCm }];
      });
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const removeFromSaved = useCallback((index: number) => setSavedItems((prev) => prev.filter((_, i) => i !== index)), []);

  const cartCount = cart.reduce((sum, i) => sum + i.quantity, 0);
  const cartLines = cart.flatMap((i) => { const p = catalogProducts.find((c) => c.id === i.productId); return p ? [{ productId: i.productId, variants: i.variants, unitPrice: i.unitPrice ?? p.price, quantity: i.quantity, tiers: p.quantityPrices }] : []; });
  const cartLotDiscount = quantityDiscounts(cartLines).reduce((sum, d) => sum + d, 0);
  const cartSubtotal = cartLines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0) - cartLotDiscount;
  const addOrder = useCallback((order: Order) => setOrders((prev) => [order, ...prev]), []);
  const patchOrder = useCallback((orderNumber: string, patch: Partial<Order>) =>
    setOrders((prev) => prev.map((o) => (o.id === orderNumber ? { ...o, ...patch } : o))), []);

  const addAddress = useCallback(async (input: CustomerAddressInput, makeDefault?: boolean): Promise<{ error?: string }> => {
    if (!customerUser) return { error: 'Non connecté.' };
    const result = await createCustomerAddress(customerUser.id, input, Boolean(makeDefault) || addresses.length === 0);
    if (result.error || !result.address) return { error: result.error ?? 'Impossible de créer l\'adresse.' };
    const created = result.address;
    setAddresses((prev) => [...prev.map((a) => (created.isDefault ? { ...a, isDefault: false } : a)), created]);
    return {};
  }, [customerUser, addresses.length]);

  const updateAddress = useCallback(async (id: string, input: CustomerAddressInput): Promise<{ error?: string }> => {
    const result = await updateCustomerAddressApi(id, input);
    if (result.error) return result;
    setAddresses((prev) => prev.map((a) => a.id === id ? { ...a, ...input } : a));
    return {};
  }, []);

  const deleteAddress = useCallback(async (id: string): Promise<{ error?: string }> => {
    const result = await deleteCustomerAddressApi(id);
    if (result.error) return result;
    setAddresses((prev) => prev.filter((a) => a.id !== id));
    return {};
  }, []);

  const setDefaultAddress = useCallback(async (id: string): Promise<{ error?: string }> => {
    if (!customerUser) return { error: 'Non connecté.' };
    const result = await setDefaultCustomerAddressApi(customerUser.id, id);
    if (result.error) return result;
    setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
    return {};
  }, [customerUser]);

  const updateCustomerInfo = useCallback((info: CustomerInfo) => setCustomerInfo(info), []);

  const value: AppState = {
    route, navigate, goBack, canGoBack, catalogProducts, catalogShops, catalogLoading, favorites, toggleFavorite, isFavorite,
    cart, addToCart, removeFromCart, updateQuantity, updateWaist, clearCart,
    saveForLater, moveToCart, removeFromSaved, savedItems,
    cartCount, cartSubtotal, cartLotDiscount, cartOpen, setCartOpen, categoryDrawerOpen, setCategoryDrawerOpen,
    orders, addOrder, patchOrder,
    addresses, addAddress, updateAddress, deleteAddress, setDefaultAddress,
    customerInfo, updateCustomerInfo,
    customerUser, ordersLoaded, authLoading,
    signUpCustomerAccount, signInCustomerAccount, startGuestCheckout, signOutCustomerAccount, resendConfirmationEmail, deleteCustomerAccount,
    updateCustomerAccount, requestPasswordReset, changePassword,
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export type { Product };

import { supabase } from '@/lib/supabaseClient';
import { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { scrollToTopNow } from '@/lib/scrollTop';
import type { Role, DeliveryStep, ShopStatus, ProductStatus, ModerationEntry, ModerationTargetType, ModerationAction } from './data';
import { missions as initialMissions, type Mission, type Product, type Shop, type Driver, type DriverTransaction, type Order, type Transaction } from './data';
import { shops as initialShops, products as initialProducts, transactions as initialTransactions, driverTransactions as initialDriverTransactions, orders as initialOrders, drivers as initialDrivers, moderationHistory as initialModerationHistory } from './data';
import { assignShopPrefixes, nextReferenceForShop } from '@/utils/reference';
import { signInSeller, signOutSeller, signUpSeller, requestSellerPasswordReset, resendSellerConfirmation, resendSellerConfirmationForIdentifier, createShopForLoggedInCustomer, type SignUpSellerInput, type SignUpSellerResult } from '@/lib/supabaseSellerAuth';
import { deleteMyAccount } from '@/lib/supabaseAccountDeletion';
import { signInAdmin, restoreAdminSession, completeAdminMfaChallenge, type AdminScope } from '@/lib/supabaseAdminAuth';
import { checkDriverUsername, createDriverPin, signInDriverWithPin, restoreDriverSession, type DriverLoginStatus } from '@/lib/supabaseDriverAuth';
import { fetchDriverMissions, acceptDeliveryMission, markStopCollected, startMissionDelivery, completeMissionDelivery } from '@/lib/supabaseDriverMissions';
import { getStaffSpace } from '@/lib/staffSpace';
import { readProMarker, writeProMarker, clearProMarker, hasStoredSupabaseSession } from './proAuthMarker';
import { retryWhileUnavailable } from './sellerSessionCore';
import { checkSellerSession } from './sellerSessionCheck';
import type { TeamSection } from '@/lib/shopTeamCore';

type Route = string;

// Ezial Pro's own sub-route lives under the same real /pro path the
// top-level AppContext already owns (e.g. /pro/seller/produits), instead
// of a plain in-memory state that reset to the role's default page on
// every refresh — that reset-on-refresh was exactly the reported bug: a
// seller/admin/driver refreshing any sub-page always landed back on their
// dashboard. Reusing the same History-API mechanism the marketplace side
// already uses (rather than introducing a second router) keeps this
// additive, and leaves /pro?driver_order=... (read by pendingDriverOrderId
// below) untouched.
function proSubRouteFromPath(): string {
  const clean = window.location.pathname.replace(/\/+$/, '');
  if (clean === '/pro' || clean === '') return '/';
  if (clean.startsWith('/pro/')) return clean.slice(4);
  return '/';
}

function writeProRoute(r: Route) {
  window.history.pushState(null, '', r === '/' ? '/pro' : `/pro${r}`);
}

interface SellerProduct extends Product {
  images?: string[];
  // Set once a product has been created in the real Supabase backend —
  // absent for products that only exist in this session's local mock state.
  supabaseProductId?: string;
}

interface ShopEdit {
  name: string;
  description: string;
  contact: string;
  pickupAddress: string;
  banner: string;
  logo: string;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  hours: string;
}

export interface Incident {
  phase: 'collection' | 'delivery';
  shopId?: string;
  reason: string;
  comment?: string;
  reportedAt: string;
}

/** Shared payload for a shop/product moderation action (flag, refuse, deactivate...). */
export interface ModerationInput {
  reason?: string;
  vendorMessage?: string;
  internalNote?: string;
}

interface AuthState {
  role: Role | null;
  identifier: string;
  name: string;
}

interface NewShopInput {
  name: string;
  ownerFirstName: string;
  ownerLastName: string;
  phone: string;
  address: string;
  description: string;
  logo?: string;
  banner?: string;
}

interface NewDriverInput {
  firstName: string;
  lastName: string;
  phone: string;
}

export interface SellerShopInfo {
  supabaseShopId: string;
  isOfficial: boolean;
}

// Vérification en deux étapes en attente pour un administrateur : le mot de
// passe (ou la session existante) est valide, mais le code de l'application
// d'authentification n'a pas encore été vérifié (session pas aal2). Tant que
// cet état existe, `role` reste null : aucun écran ni aucune donnée de
// l'administration n'est chargé.
export interface AdminMfaChallengeState {
  factorId: string;
  identifier: string;
  // true au retour sur une session existante (rechargement) : la page
  // demandée est conservée après la vérification, comme pour une
  // restauration de session ordinaire.
  keepRoute: boolean;
}

// Personne « opérations » : seules les pages des tickets de livraison lui sont ouvertes.
const OPS_HOME_ROUTE = '/admin/tickets';
function isTicketRoute(r: string): boolean {
  const clean = r.split('?')[0];
  return clean === OPS_HOME_ROUTE || clean.startsWith(`${OPS_HOME_ROUTE}/`);
}

interface ProState extends AuthState {
  /** Session existante en cours de vérification : afficher un chargement, pas la connexion. */
  authRestoring: boolean;
  /** Session enregistrée mais vérification impossible (réseau, serveur) : le vendeur reste connecté. */
  authRestoreFailed: boolean;
  retryAuthRestore: () => void;
  abandonAuthRestore: () => void;
  route: Route;
  navigate: (r: Route) => void;
  login: (role: Role, identifier: string, name: string, shopInfo?: SellerShopInfo) => void;
  logout: () => void;
  missions: Mission[];
  acceptMission: (id: string) => Promise<{ error?: string }>;
  advanceMission: (id: string) => void;
  advanceSubOrder: (orderId: string, shopId: string, fulfillment: 'delivery' | 'pickup') => void;
  getSubOrderStatus: (orderId: string, shopId: string, original: string) => string;
  setProductStatus: (productId: string, status: ProductStatus) => void;
  productStatusUpdates: Record<string, ProductStatus>;
  // Seller product management
  sellerProducts: SellerProduct[];
  // Returns the reference the product was saved with, synchronously. Pass
  // forcedReference to use an already-known value (e.g. one just confirmed
  // by a real Supabase insert) instead of generating one from local mock
  // state — local generation must never be the source of truth once a
  // product is actually backed by Supabase.
  addSellerProduct: (product: Omit<SellerProduct, 'reference'>, forcedReference?: string) => string;
  updateSellerProduct: (id: string, product: SellerProduct) => void;
  deleteSellerProduct: (id: string) => void;
  // Seller shop editing
  sellerShop: Shop | null;
  updateSellerShop: (edit: ShopEdit) => void;
  updateSellerPin: (newPin: string) => boolean;
  // The seller's real Supabase shop id (shops.id, matched via
  // shops.owner_id = auth.uid()) — null until a real Supabase Auth session
  // has been verified to own a real shop. This is the id product-creation
  // code must use; never a hardcoded/mock shop id.
  sellerSupabaseShopId: string | null;
  // From shops.is_official for the signed-in seller's real shop — never a
  // hardcoded id/slug/name. Drives removing the active-product limit for
  // the official Ezial shop (SellerProducts, SellerDashboard).
  sellerShopIsOfficial: boolean;
  /** null = propriétaire ; sinon personne de l'équipe d'Ezial Boutique, limitée à ces pages (la base revérifie tout). */
  sellerMemberSections: TeamSection[] | null;
  // Seller login — authenticates seller_code + password against Supabase
  // Auth, then verifies the account owns a real shop (shops.owner_id =
  // auth.uid()) before granting access.
  verifySellerLogin: (identifier: string, password: string) => Promise<{ shop: { sellerId: string; name: string; supabaseShopId: string; isOfficial: boolean } } | { error: string; code?: 'unconfirmed' }>;
  // Self-service shop signup (new sellers only) — creates the real
  // Supabase Auth user + a 'draft' shop row in one step.
  signUpSellerAccount: (input: SignUpSellerInput) => Promise<{ status: 'confirmed'; shop: { sellerId: string; name: string; supabaseShopId: string; isOfficial: boolean } } | { status: 'pending_confirmation' } | { error: string; code?: 'email_taken' }>;
  // "Devenir vendeur" shortcut for a customer already signed in on this
  // device — see continueAsSellerWithCurrentAccount below.
  continueAsSellerWithCurrentAccount: (input: { shopName: string; username: string }) => Promise<{ status: 'confirmed'; shop: { sellerId: string; name: string; supabaseShopId: string; isOfficial: boolean } } | { error: string }>;
  requestSellerPasswordReset: (email: string) => Promise<{ error?: string }>;
  resendSellerConfirmationEmail: (email: string) => Promise<{ error?: string }>;
  // Login-screen resend — the seller may have typed a username instead of
  // an email, so this resolves it first (verifySellerLogin already does
  // the same resolution internally, but has no email left over to reuse).
  resendSellerConfirmationForLogin: (identifier: string, password: string) => Promise<{ error?: string }>;
  deleteSellerAccount: () => Promise<{ error?: string }>;
  // Admin login — authenticates a real email + password against Supabase
  // Auth, then verifies the account is listed in public.admins before
  // granting access. Needed so RLS on manually-managed content (Hero,
  // "À découvrir") can actually restrict writes to admins.
  // { mfaRequired } : mot de passe accepté, mais le compte a une double
  // authentification active — adminMfaChallenge est alors renseigné et
  // l'écran de vérification remplace le formulaire (rien d'autre à faire
  // côté appelant).
  verifyAdminLogin: (email: string, password: string) => Promise<{ name: string } | { mfaRequired: true } | { error: string }>;
  // Non null tant que la vérification en deux étapes d'un administrateur
  // est en attente (après le mot de passe, ou au rechargement d'une session
  // qui n'est pas aal2).
  adminMfaChallenge: AdminMfaChallengeState | null;
  // Vérifie le code à 6 chiffres ; en cas de succès, ouvre l'espace admin.
  // `fatal` : inutile de ressaisir un code, il faut se reconnecter.
  submitAdminMfaCode: (code: string) => Promise<{ error?: string; fatal?: boolean }>;
  // Portée de la session admin, relue sur le serveur à chaque connexion et
  // rechargement : 'owner' (compte principal), 'admin', 'ops' (tickets de
  // livraison uniquement). null hors session admin.
  adminScope: AdminScope | null;
  // Driver login — username + NIP (4 digits), never an email/password the
  // driver has to see. checkDriverUsername tells the UI whether to show
  // "create your PIN" or "enter your PIN"; the other two each establish a
  // real Supabase Auth session on success (see supabaseDriverAuth.ts).
  checkDriverUsername: (username: string) => Promise<DriverLoginStatus | { error: string }>;
  createDriverPin: (username: string, pin: string) => Promise<{ id: string; username: string; name: string } | { error: string }>;
  signInDriverWithPin: (username: string, pin: string) => Promise<{ id: string; username: string; name: string } | { error: string }>;
  // Seller transactions
  sellerTransactions: typeof initialTransactions;
  // Driver state — backed by real delivery_missions/delivery_stops/orders
  // once a real driver session is active; empty until then, never mock.
  driverAvailable: boolean;
  setDriverAvailable: (available: boolean) => void;
  // Every mission visible to the signed-in driver under RLS (their own +
  // still-unclaimed ones) — used by DriverMissionDetail to look a mission
  // up by id, including ones not yet accepted.
  driverVisibleMissions: Mission[];
  isDriverMissionsLoading: boolean;
  driverActionError: string | null;
  clearDriverActionError: () => void;
  driverMissions: Mission[];
  availableMissions: Mission[];
  // Every mission this driver has accepted and not yet delivered — a
  // driver can run several at once (e.g. nearby pickups/sectors), so this
  // is never collapsed down to a single "the" active mission.
  activeMissions: Mission[];
  completedMissions: Mission[];
  driverTransactions: DriverTransaction[];
  /** startWhenDone = false : un fournisseur reste à collecter, la livraison ne démarre pas encore. */
  collectParcel: (missionId: string, shopId: string, startWhenDone?: boolean) => Promise<{ error?: string }>;
  startDelivery: (missionId: string) => Promise<{ error?: string }>;
  completeDelivery: (missionId: string, code: string) => Promise<{ error?: string }>;
  reportIncident: (missionId: string, incident: Incident) => Promise<{ error?: string }>;
  // Admin state
  allOrders: Order[];
  allShops: Shop[];
  allDrivers: Driver[];
  allProducts: Product[];
  allTransactions: Transaction[];
  allDriverTransactions: DriverTransaction[];
  cancelledOrders: string[];
  refundedOrders: string[];
  resolvedIncidents: string[];
  payoutStatuses: Record<string, 'pending' | 'available' | 'paid'>;
  driverPayoutStatuses: Record<string, 'pending' | 'available' | 'paid'>;
  // Moderation history — append-only log for shops & products
  moderationHistory: ModerationEntry[];
  getModerationHistory: (targetType: ModerationTargetType, targetId: string) => ModerationEntry[];
  getLatestModeration: (targetType: ModerationTargetType, targetId: string) => ModerationEntry | null;
  // Admin actions — products
  validateProduct: (productId: string) => void;
  refuseProduct: (productId: string, input: ModerationInput) => void;
  flagProduct: (productId: string, input: ModerationInput) => void;
  deactivateProduct: (productId: string, input: ModerationInput) => void;
  reactivateProduct: (productId: string, input?: ModerationInput) => void;
  // Admin actions — shops
  deactivateShop: (shopId: string, input: ModerationInput) => void;
  flagShop: (shopId: string, input: ModerationInput) => void;
  reactivateShop: (shopId: string, input?: ModerationInput) => void;
  updateShopInfo: (shopId: string, edit: Partial<Pick<Shop, 'name' | 'description' | 'contact' | 'pickupAddress' | 'categoryFocus' | 'logo' | 'banner'>>) => void;
  // Admin actions — orders & payouts
  cancelOrder: (orderId: string) => void;
  refundOrder: (orderId: string) => void;
  resolveIncident: (missionId: string) => void;
  markSellerPaid: (transactionId: string) => void;
  markDriverPaid: (driverId: string) => void;
  createShop: (input: NewShopInput) => Shop;
  createDriver: (input: NewDriverInput) => Driver;
  toggleDriverStatus: (driverId: string, status: 'active' | 'suspended') => void;
}

const ProContext = createContext<ProState | null>(null);

export function usePro(): ProState {
  const ctx = useContext(ProContext);
  if (!ctx) throw new Error('usePro must be used within ProProvider');
  return ctx;
}

const deliverySteps: DeliveryStep[] = ['accepted', 'to_collection', 'collected', 'all_collected', 'to_customer', 'arrived', 'delivered'];

const deliveryFlow = ['confirmed', 'preparing', 'ready'];
const pickupFlow = ['confirmed', 'preparing', 'ready_for_pickup', 'picked_up'];

function generateIdentifier(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z]/g, '').toUpperCase().replace(/\s+/g, '');
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `${cleaned}${digits}`;
}

// Read once per page load — the QR code on a delivery label encodes
// /pro?driver_order=<orderId>, so scanning it after the driver is already
// authenticated jumps straight to that mission instead of the plain
// dashboard. Never trusted on its own: the caller only uses this once role
// is actually 'driver', and DriverMissionDetail's own isAssigned/isAvailable
// checks still gate what that screen actually shows.
function pendingDriverOrderId(): string | null {
  return new URLSearchParams(window.location.search).get('driver_order');
}

export function ProProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [name, setName] = useState('');
  const [route, setRoute] = useState<Route>(proSubRouteFromPath);
  const [missions, setMissions] = useState<Mission[]>(initialMissions);
  const [productStatusUpdates, setProductStatusUpdates] = useState<Record<string, ProductStatus>>({});
  const [orderUpdates, setOrderUpdates] = useState<Record<string, string>>({});
  const [sellerProducts, setSellerProducts] = useState<SellerProduct[]>(initialProducts);
  const [sellerShop, setSellerShop] = useState<Shop | null>(null);
  const [sellerSupabaseShopId, setSellerSupabaseShopId] = useState<string | null>(null);
  const [sellerShopIsOfficial, setSellerShopIsOfficial] = useState(false);
  const [sellerMemberSections, setSellerMemberSections] = useState<TeamSection[] | null>(null);
  // Rempli par la vérification du compte (connexion ou reprise), lu par login().
  const memberSectionsRef = useRef<TeamSection[] | null>(null);
  const [sellerTransactions] = useState(initialTransactions);
  const [driverAvailable, setDriverAvailable] = useState(true);
  // Real, Supabase-backed missions visible to the signed-in driver — starts
  // empty and is only ever populated by loadDriverMissions(); never falls
  // back to the mock `missions` array below (that one stays admin-only).
  const [driverVisibleMissions, setDriverVisibleMissions] = useState<Mission[]>([]);
  const [isDriverMissionsLoading, setIsDriverMissionsLoading] = useState(false);
  const [driverActionError, setDriverActionError] = useState<string | null>(null);
  const [adminMfaChallenge, setAdminMfaChallenge] = useState<AdminMfaChallengeState | null>(null);
  const [adminScope, setAdminScope] = useState<AdminScope | null>(null);
  // Copie lue par login() (appelé juste après verifyAdminLogin, avant le rendu suivant).
  const adminScopeRef = useRef<AdminScope | null>(null);
  // Vérification d'une session existante en cours (ouverture de l'application) : l'écran
  // de connexion n'est pas montré pendant ce temps (il « clignotait » plusieurs secondes
  // avant l'ouverture de la boutique). Vrai seulement s'il y a quelque chose à vérifier.
  const [authRestoring, setAuthRestoring] = useState<boolean>(() => {
    const marker = readProMarker();
    if (marker) return true;
    return getStaffSpace() === null && hasStoredSupabaseSession();
  });
  // Session enregistrée mais vérification impossible pour l'instant (réseau, serveur) :
  // ni écran de connexion, ni déconnexion — un écran d'attente avec « Réessayer ».
  const [authRestoreFailed, setAuthRestoreFailed] = useState(false);

  // Admin state
  const [allShops, setAllShops] = useState<Shop[]>(initialShops);
  const [allDrivers, setAllDrivers] = useState<Driver[]>(initialDrivers);

  // Stable EZ-XXX-#### prefix per shop, used to generate product references.
  const shopPrefixes = useMemo(
    () => assignShopPrefixes(allShops.map((s) => ({ id: s.id, name: s.name }))),
    [allShops],
  );
  const [moderationHistory, setModerationHistory] = useState<ModerationEntry[]>(initialModerationHistory);
  const [cancelledOrders, setCancelledOrders] = useState<string[]>([]);
  const [refundedOrders, setRefundedOrders] = useState<string[]>([]);
  const [resolvedIncidents, setResolvedIncidents] = useState<string[]>([]);
  const [payoutStatuses, setPayoutStatuses] = useState<Record<string, 'pending' | 'available' | 'paid'>>({});
  const [driverPayoutStatuses, setDriverPayoutStatuses] = useState<Record<string, 'pending' | 'available' | 'paid'>>({});

  // Fetches the real Supabase missions visible to the signed-in driver and
  // replaces local state with them — the single place that state is ever
  // written, so login/session-restore/every mutation stay consistent.
  const loadDriverMissions = useCallback(async (): Promise<Mission[]> => {
    setIsDriverMissionsLoading(true);
    const real = await fetchDriverMissions();
    setDriverVisibleMissions(real);
    setIsDriverMissionsLoading(false);
    return real;
  }, []);

  useEffect(() => {
    const parsed = readProMarker();
    if (!parsed) return;

    // '/' means the path was bare /pro (a fresh entry, no sub-page) — only
    // then does session restore pick the role's default landing route. A
    // refresh on a specific sub-page (e.g. #/pro/seller/produits) already
    // has that route from proSubRouteFromPath's initial state above, and
    // must not be overwritten back to the dashboard once the role confirms.
    const requestedRoute = proSubRouteFromPath();

    if (parsed.role === 'driver') {
      // Driver sessions are never trusted from sessionStorage alone — the
      // real Supabase session must still exist AND profiles.role must still
      // be 'driver' before the driver area opens.
      (async () => {
        const driver = await retryWhileUnavailable(restoreDriverSession);
        // Toujours impossible : écran de connexion, mais repère et session gardés pour la prochaine ouverture.
        if (driver === 'unavailable') { setAuthRestoring(false); return; }
        if (!driver) {
          clearProMarker();
          setAuthRestoring(false);
          return;
        }
        setRole('driver');
        setIdentifier(parsed.identifier);
        setName(driver.name);
        setAuthRestoring(false);
        const real = await loadDriverMissions();
        if (requestedRoute !== '/') return;
        const pendingOrderId = pendingDriverOrderId();
        const pendingMission = pendingOrderId ? real.find((m) => m.orderId === pendingOrderId) : undefined;
        const target = pendingMission ? `/driver/livraisons/${pendingMission.id}` : '/driver';
        setRoute(target);
        writeProRoute(target);
      })();
      return;
    }

    if (parsed.role === 'admin') {
      // Admin sessions are never trusted from sessionStorage alone — the
      // real Supabase session must still exist AND still be listed in
      // public.admins before the admin area opens.
      (async () => {
        const admin = await retryWhileUnavailable(restoreAdminSession);
        setAuthRestoring(false);
        if (admin === 'unavailable') return; // repère et session gardés pour la prochaine ouverture
        if (!admin) {
          clearProMarker();
          return;
        }
        if ('mfaRequired' in admin) {
          // Session valide mais pas aal2 alors qu'un facteur vérifié est
          // inscrit : l'espace admin reste fermé (role null) jusqu'au code.
          setAdminMfaChallenge({ factorId: admin.factorId, identifier: parsed.identifier, keepRoute: true });
          return;
        }
        adminScopeRef.current = admin.scope;
        setAdminScope(admin.scope);
        setRole('admin');
        setIdentifier(parsed.identifier);
        setName(admin.name);
        if (admin.scope === 'ops') {
          if (!isTicketRoute(requestedRoute)) { setRoute(OPS_HOME_ROUTE); writeProRoute(OPS_HOME_ROUTE); }
        } else if (requestedRoute === '/') { setRoute('/admin'); writeProRoute('/admin'); }
      })();
      return;
    }

    // Espace boutique : repris par restoreSeller() (effet plus bas), qui sait
    // distinguer « pas connecté » d'une simple erreur de réseau.
    // Deliberately mount-only — re-running this on every `missions` update
    // (e.g. after collectParcel) would re-navigate the driver back to a
    // stale deep link on each unrelated state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mirrors AppContext's own popstate handling — lets the browser's
  // Back/Forward buttons move between Pro sub-pages too, and keeps `route`
  // correct if the URL ever changes from outside navigate() itself.
  useEffect(() => {
    const onPop = () => setRoute(proSubRouteFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((r: Route) => {
    setRoute(r);
    writeProRoute(r);
    scrollToTopNow();
  }, []);

  const login = useCallback((r: Role, id: string, n: string, shopInfo?: SellerShopInfo) => {
    // Lu avant writeProRoute, qui remplace l'adresse : sinon le lien du QR code était perdu à la connexion.
    const pendingOrderId = r === 'driver' ? pendingDriverOrderId() : null;
    setRole(r);
    setIdentifier(id);
    setName(n);
    const target = r === 'admin' ? (adminScopeRef.current === 'ops' ? OPS_HOME_ROUTE : '/admin') : r === 'seller' ? '/seller' : '/driver';
    setRoute(target);
    writeProRoute(target);
    if (r === 'seller') {
      const shop = initialShops.find((s) => s.sellerId === id);
      setSellerShop(shop ?? null);
      setSellerSupabaseShopId(shopInfo?.supabaseShopId ?? null);
      setSellerShopIsOfficial(shopInfo?.isOfficial ?? false);
      setSellerMemberSections(memberSectionsRef.current);
    }
    if (r === 'driver') {
      // The QR-code deep link (/pro?driver_order=...) can only be resolved
      // once real missions are fetched — jump there once they land instead
      // of blocking the initial navigation on the network round trip.
      void loadDriverMissions().then((real) => {
        const pendingMission = pendingOrderId ? real.find((m) => m.orderId === pendingOrderId) : undefined;
        if (pendingMission) {
          const t = `/driver/livraisons/${pendingMission.id}`;
          setRoute(t);
          writeProRoute(t);
        }
      });
    }
    writeProMarker({ role: r, identifier: id, name: n });
  }, [loadDriverMissions]);

  // Reprise de l'espace boutique à l'ouverture de l'application. La session n'est
  // jamais crue sur la seule copie locale : la vraie session Supabase et la boutique
  // possédée (shops.owner_id = auth.uid()) sont revérifiées auprès du serveur.
  // - Repère « boutique ouverte » présent : on rouvre la boutique.
  // - Pas de repère (lien de confirmation ou de nouveau mot de passe ouvert dans un
  //   nouvel onglet, repère effacé…) mais une session Supabase enregistrée, sur /pro ou
  //   une page vendeur : on regarde si elle possède une boutique.
  // Une erreur passagère (réseau coupé ou lent, appli reprise après une mise en veille,
  // serveur momentanément indisponible) ne déconnecte plus : le repère et la session
  // sont gardés, l'écran « Connexion impossible pour le moment » remplace l'écran de
  // connexion et la vérification est refaite automatiquement (21 nov. 2026 : c'était
  // la cause des « déconnexions » à répétition — le vendeur retapait son mot de passe).
  const restoreInFlight = useRef(false);
  const restoreAbandoned = useRef(false);
  const restoreSeller = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (restoreInFlight.current || restoreAbandoned.current) return;
    const marker = readProMarker();
    if (marker && marker.role !== 'seller') return;
    const requested = proSubRouteFromPath();
    if (!marker && (getStaffSpace() !== null || !hasStoredSupabaseSession() || (requested !== '/' && !requested.startsWith('/seller')))) {
      setAuthRestoring(false);
      return;
    }
    restoreInFlight.current = true;
    if (!silent) setAuthRestoring(true);
    try {
      const check = await checkSellerSession();
      if (restoreAbandoned.current) return;
      if (check.kind === 'unavailable') { setAuthRestoreFailed(true); return; }
      setAuthRestoreFailed(false);
      if (check.kind !== 'seller') {
        // Vraiment déconnecté, ou session d'acheteur sans boutique (laissée telle quelle).
        if (marker) clearProMarker();
        return;
      }
      const { shop } = check;
      memberSectionsRef.current = shop.memberSections;
      if (marker) {
        setRole('seller');
        setIdentifier(marker.identifier);
        setName(shop.shopName);
        setSellerSupabaseShopId(shop.shopId);
        setSellerShopIsOfficial(shop.isOfficial);
        setSellerMemberSections(shop.memberSections);
        if (requested === '/') { setRoute('/seller'); writeProRoute('/seller'); }
        setSellerShop(initialShops.find((s) => s.sellerId === marker.identifier) ?? null);
      } else {
        login('seller', shop.sellerCode || shop.shopId, shop.shopName, { supabaseShopId: shop.shopId, isOfficial: shop.isOfficial });
        // Page vendeur demandée (lien direct, notification) : on y reste.
        if (requested !== '/') { setRoute(requested); writeProRoute(requested); }
      }
    } finally {
      restoreInFlight.current = false;
      setAuthRestoring(false);
    }
  }, [login]);

  useEffect(() => {
    void restoreSeller();
    // Une seule fois à l'ouverture ; les nouvelles tentatives passent par l'effet ci-dessous.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Vérification impossible : nouvelle tentative au retour du réseau, au retour dans
  // l'application et toutes les 15 s, sans rien demander au vendeur.
  useEffect(() => {
    if (!authRestoreFailed || role) return;
    const retry = () => { void restoreSeller({ silent: true }); };
    const onVisible = () => { if (document.visibilityState === 'visible') retry(); };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(retry, 15_000);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [authRestoreFailed, role, restoreSeller]);

  const retryAuthRestore = useCallback(() => { void restoreSeller(); }, [restoreSeller]);

  // « Se connecter avec un autre compte » depuis l'écran « Connexion impossible » :
  // plus de nouvelle tentative, le formulaire de connexion s'affiche.
  const abandonAuthRestore = useCallback(() => {
    restoreAbandoned.current = true;
    setAuthRestoreFailed(false);
    setAuthRestoring(false);
  }, []);

  const logout = useCallback(() => {
    setRole(null);
    setIdentifier('');
    setName('');
    setRoute('/');
    writeProRoute('/');
    setSellerShop(null);
    setSellerSupabaseShopId(null);
    setSellerShopIsOfficial(false);
    memberSectionsRef.current = null;
    setSellerMemberSections(null);
    setDriverVisibleMissions([]);
    setDriverActionError(null);
    setAdminMfaChallenge(null);
    adminScopeRef.current = null;
    setAdminScope(null);
    setAuthRestoreFailed(false);
    clearProMarker();
    // Fire-and-forget: the local session is already cleared above regardless
    // of whether the Supabase sign-out call itself succeeds.
    void signOutSeller();
  }, []);

  const clearDriverActionError = useCallback(() => setDriverActionError(null), []);

  const acceptMission = useCallback(async (id: string): Promise<{ error?: string }> => {
    setDriverActionError(null);
    const { error } = await acceptDeliveryMission(id);
    if (error) {
      setDriverActionError(error);
      return { error };
    }
    await loadDriverMissions();
    return {};
  }, [loadDriverMissions]);

  const advanceMission = useCallback((id: string) => {
    setMissions((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const currentIdx = deliverySteps.indexOf(m.step);
        const nextStep = deliverySteps[Math.min(currentIdx + 1, deliverySteps.length - 1)];
        return { ...m, step: nextStep };
      }),
    );
  }, []);

  const advanceSubOrder = useCallback((orderId: string, shopId: string, fulfillment: 'delivery' | 'pickup') => {
    setOrderUpdates((prev) => {
      const key = `${orderId}:${shopId}`;
      const flow = fulfillment === 'pickup' ? pickupFlow : deliveryFlow;
      const current = prev[key] ?? 'confirmed';
      const idx = flow.indexOf(current);
      const next = flow[Math.min(idx + 1, flow.length - 1)];
      return { ...prev, [key]: next };
    });
  }, []);

  const getSubOrderStatus = useCallback((orderId: string, shopId: string, original: string): string => {
    const key = `${orderId}:${shopId}`;
    return orderUpdates[key] ?? original;
  }, [orderUpdates]);

  const setProductStatus = useCallback((productId: string, status: ProductStatus) => {
    setProductStatusUpdates((prev) => ({ ...prev, [productId]: status }));
  }, []);

  const addSellerProduct = useCallback((product: Omit<SellerProduct, 'reference'>, forcedReference?: string): string => {
    const reference = forcedReference ?? nextReferenceForShop(shopPrefixes, sellerProducts, product.shopId);
    setSellerProducts((prev) => [{ ...product, reference }, ...prev]);
    return reference;
  }, [shopPrefixes, sellerProducts]);

  // The reference is assigned once at creation and can never be changed by
  // the seller — always keep the original, regardless of what is passed in.
  const updateSellerProduct = useCallback((id: string, updated: SellerProduct) => {
    setSellerProducts((prev) => prev.map((p) => (p.id === id ? { ...updated, reference: p.reference } : p)));
  }, []);

  const deleteSellerProduct = useCallback((id: string) => {
    setSellerProducts((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const updateSellerShop = useCallback((edit: ShopEdit) => {
    setSellerShop((prev) => prev ? { ...prev, name: edit.name, description: edit.description, contact: edit.contact, pickupAddress: edit.pickupAddress, banner: edit.banner, logo: edit.logo, pickupEnabled: edit.pickupEnabled, deliveryEnabled: edit.deliveryEnabled } : prev);
  }, []);

  // Cosmetic only: this PIN has no bearing on real authentication anymore —
  // seller login goes through Supabase Auth (seller_code + real password).
  // Kept so the seller settings page keeps working unchanged; a real
  // password-change/reset flow (by the seller or an admin) is a separate,
  // not-yet-built feature.
  const updateSellerPin = useCallback((newPin: string): boolean => {
    if (!/^\d{4}$/.test(newPin)) return false;
    setSellerShop((prev) => prev ? { ...prev, pin: newPin } : prev);
    return true;
  }, []);

  const verifySellerLogin = useCallback(async (rawIdentifier: string, password: string): Promise<{ shop: { sellerId: string; name: string; supabaseShopId: string; isOfficial: boolean } } | { error: string; code?: 'unconfirmed' }> => {
    const id = rawIdentifier.trim();
    const result = await signInSeller(id, password);
    if ('error' in result) return { error: result.error, code: result.code };
    memberSectionsRef.current = result.memberSections;
    return { shop: { sellerId: id.toUpperCase(), name: result.shopName, supabaseShopId: result.shopId, isOfficial: result.isOfficial } };
  }, []);

  const resendSellerConfirmationForLogin = useCallback(async (identifier: string, password: string) => resendSellerConfirmationForIdentifier(identifier, password), []);

  const signUpSellerAccount = useCallback(async (input: SignUpSellerInput): Promise<{ status: 'confirmed'; shop: { sellerId: string; name: string; supabaseShopId: string; isOfficial: boolean } } | { status: 'pending_confirmation' } | { error: string; code?: 'email_taken' }> => {
    const result: SignUpSellerResult = await signUpSeller(input);
    if ('error' in result) return { error: result.error, code: result.code };
    if (result.status === 'pending_confirmation') return { status: 'pending_confirmation' };
    return { status: 'confirmed', shop: { sellerId: input.username.trim().toLowerCase(), name: result.shop.shopName, supabaseShopId: result.shop.shopId, isOfficial: result.shop.isOfficial } };
  }, []);

  // "Devenir vendeur" for a customer already signed in on this device —
  // no email/password asked again, the live session is itself the proof.
  const continueAsSellerWithCurrentAccount = useCallback(async (input: { shopName: string; username: string }): Promise<{ status: 'confirmed'; shop: { sellerId: string; name: string; supabaseShopId: string; isOfficial: boolean } } | { error: string }> => {
    const result: SignUpSellerResult = await createShopForLoggedInCustomer(input);
    if ('error' in result) return { error: result.error };
    // createShopForLoggedInCustomer never asks Supabase Auth to create a new
    // user (the session already exists), so 'pending_confirmation' never
    // actually happens here — kept only because it shares SignUpSellerResult's type.
    if (result.status === 'pending_confirmation') return { error: 'Une erreur inattendue est survenue. Réessayez.' };
    return { status: 'confirmed', shop: { sellerId: input.username.trim().toLowerCase(), name: result.shop.shopName, supabaseShopId: result.shop.shopId, isOfficial: result.shop.isOfficial } };
  }, []);

  const requestSellerPasswordResetAction = useCallback(async (email: string) => requestSellerPasswordReset(email), []);
  const resendSellerConfirmationEmail = useCallback(async (email: string) => resendSellerConfirmation(email), []);

  const deleteSellerAccount = useCallback(async (): Promise<{ error?: string }> => {
    if (!sellerSupabaseShopId) return { error: 'Aucune boutique associée à ce compte.' };
    const result = await deleteMyAccount();
    if (result.error) return result;
    logout();
    return {};
  }, [sellerSupabaseShopId, logout]);

  const verifyAdminLogin = useCallback(async (email: string, password: string): Promise<{ name: string } | { mfaRequired: true } | { error: string }> => {
    const identifier = email.trim();
    const result = await signInAdmin(identifier, password);
    if ('error' in result) return { error: result.error };
    if ('mfaRequired' in result) {
      setAdminMfaChallenge({ factorId: result.factorId, identifier, keepRoute: false });
      // Même marqueur qu'une session admin ordinaire, pour qu'un rechargement
      // pendant la vérification revienne sur l'écran du code (et non sur le
      // formulaire). Jamais cru seul : restoreAdminSession() revalide tout.
      writeProMarker({ role: 'admin', identifier, name: '' });
      return { mfaRequired: true };
    }
    adminScopeRef.current = result.scope;
    setAdminScope(result.scope);
    return { name: result.name };
  }, []);

  const submitAdminMfaCode = useCallback(async (code: string): Promise<{ error?: string; fatal?: boolean }> => {
    if (!adminMfaChallenge) return { error: 'Session expirée. Reconnectez-vous.', fatal: true };
    const result = await completeAdminMfaChallenge(adminMfaChallenge.factorId, code);
    if ('error' in result) return { error: result.error, fatal: result.fatal };

    setAdminMfaChallenge(null);
    adminScopeRef.current = result.scope;
    setAdminScope(result.scope);
    setRole('admin');
    setIdentifier(adminMfaChallenge.identifier);
    setName(result.name);
    writeProMarker({ role: 'admin', identifier: adminMfaChallenge.identifier, name: result.name });
    // Même règle que login() et que la restauration de session : après le
    // mot de passe, toujours le tableau de bord ; au rechargement d'une
    // sous-page de l'administration, cette sous-page est conservée.
    // Personne « opérations » : toujours une page des tickets.
    if (result.scope === 'ops') {
      if (!adminMfaChallenge.keepRoute || !isTicketRoute(proSubRouteFromPath())) {
        setRoute(OPS_HOME_ROUTE);
        writeProRoute(OPS_HOME_ROUTE);
      }
    } else if (!adminMfaChallenge.keepRoute || !proSubRouteFromPath().startsWith('/admin')) {
      setRoute('/admin');
      writeProRoute('/admin');
    }
    return {};
  }, [adminMfaChallenge]);

  const checkDriverUsernameAction = useCallback((username: string) => checkDriverUsername(username), []);
  const createDriverPinAction = useCallback((username: string, pin: string) => createDriverPin(username, pin), []);
  const signInDriverWithPinAction = useCallback((username: string, pin: string) => signInDriverWithPin(username, pin), []);

  // === Driver actions — every mutation writes to Supabase first, then
  // refetches so local state always reflects what was actually persisted
  // (never an optimistic guess that could drift from the real row). ===

  // Parcours simplifié (demande de la propriétaire, 25 nov. 2026) : plus de
  // bouton « Commencer la livraison ». Dès que le dernier colis est
  // récupéré, la mission passe en « out_for_delivery » (transition déjà
  // autorisée par le serveur, qui l'exige avant driver_complete_delivery).
  // Le client n'est donc prévenu « Livreur en route » qu'une fois tous les
  // colis en main, comme avant.
  const collectParcel = useCallback(async (missionId: string, shopId: string, startWhenDone = true): Promise<{ error?: string }> => {
    setDriverActionError(null);
    const mission = driverVisibleMissions.find((m) => m.id === missionId);
    const stopId = mission?.collections.find((c) => c.shopId === shopId)?.stopId;
    if (!mission || !stopId) {
      const error = 'Point de collecte introuvable.';
      setDriverActionError(error);
      return { error };
    }
    const { error } = await markStopCollected(stopId);
    if (error) {
      setDriverActionError(error);
      return { error };
    }
    const isLastStop = mission.collections.every((c) => c.collected || c.shopId === shopId);
    if (startWhenDone && isLastStop && mission.step !== 'to_customer' && mission.step !== 'delivered') {
      const started = await startMissionDelivery(missionId);
      if (started.error) setDriverActionError(started.error);
    }
    await loadDriverMissions();
    return {};
  }, [driverVisibleMissions, loadDriverMissions]);

  // Rattrapage seulement (mission restée « colis récupérés » après une
  // coupure réseau) : appelé automatiquement, jamais par un bouton dédié.
  const startDelivery = useCallback(async (missionId: string): Promise<{ error?: string }> => {
    setDriverActionError(null);
    const { error } = await startMissionDelivery(missionId);
    if (error) {
      setDriverActionError(error);
      return { error };
    }
    await loadDriverMissions();
    return {};
  }, [loadDriverMissions]);

  const completeDelivery = useCallback(async (missionId: string, code: string): Promise<{ error?: string }> => {
    const result = await completeMissionDelivery(missionId, code);
    if (!result.error) await loadDriverMissions();
    return result;
  }, [loadDriverMissions]);

  // Enregistré en base et transmis à l'administration (docs/sql/commande-retournee.sql) ; affiché au livreur seulement si c'est parti.
  const reportIncident = useCallback(async (missionId: string, incident: Incident): Promise<{ error?: string }> => {
    const { error } = await supabase.rpc('driver_report_problem', {
      p_mission_id: missionId, p_phase: incident.phase, p_shop_id: incident.shopId ?? null, p_reason: incident.reason, p_comment: incident.comment ?? null,
    });
    if (error) return { error: error.code === 'P0001' ? error.message : 'Message non envoyé. Vérifiez votre connexion et réessayez.' };
    setDriverVisibleMissions((prev) => prev.map((m) => (m.id === missionId ? { ...m, incident } : m)));
    return {};
  }, []);

  // === Admin actions ===

  // Appends one immutable line to the moderation log. This is the single
  // place a ModerationEntry is ever created — never mutated afterwards, so
  // the trail survives status changes in either direction.
  const logModeration = useCallback((targetType: ModerationTargetType, targetId: string, action: ModerationAction, input?: ModerationInput) => {
    const entry: ModerationEntry = {
      id: `mh-${Date.now()}-${Math.round(Math.random() * 1000)}`,
      targetType,
      targetId,
      action,
      reason: input?.reason,
      vendorMessage: input?.vendorMessage,
      internalNote: input?.internalNote,
      adminName: name || 'Admin EZIAL',
      date: new Date().toISOString(),
    };
    setModerationHistory((prev) => [entry, ...prev]);
  }, [name]);

  // Always sorted newest first by date — never relies on array/insertion order,
  // so mock data can be authored chronologically without breaking "latest".
  const getModerationHistory = useCallback((targetType: ModerationTargetType, targetId: string) =>
    moderationHistory
      .filter((e) => e.targetType === targetType && e.targetId === targetId)
      .sort((a, b) => (a.date < b.date ? 1 : -1)),
  [moderationHistory]);

  const getLatestModeration = useCallback((targetType: ModerationTargetType, targetId: string) =>
    getModerationHistory(targetType, targetId)[0] ?? null, [getModerationHistory]);

  // --- Products ---

  const validateProduct = useCallback((productId: string) => {
    setProductStatusUpdates((prev) => ({ ...prev, [productId]: 'published' }));
    logModeration('product', productId, 'validated');
  }, [logModeration]);

  const refuseProduct = useCallback((productId: string, input: ModerationInput) => {
    setProductStatusUpdates((prev) => ({ ...prev, [productId]: 'changes_requested' }));
    logModeration('product', productId, 'refused', input);
  }, [logModeration]);

  const flagProduct = useCallback((productId: string, input: ModerationInput) => {
    setProductStatusUpdates((prev) => ({ ...prev, [productId]: 'flagged' }));
    logModeration('product', productId, 'flagged', input);
  }, [logModeration]);

  const deactivateProduct = useCallback((productId: string, input: ModerationInput) => {
    setProductStatusUpdates((prev) => ({ ...prev, [productId]: 'inactive' }));
    logModeration('product', productId, 'deactivated', input);
  }, [logModeration]);

  const reactivateProduct = useCallback((productId: string, input?: ModerationInput) => {
    setProductStatusUpdates((prev) => ({ ...prev, [productId]: 'published' }));
    logModeration('product', productId, 'reactivated', input);
  }, [logModeration]);

  // --- Shops ---

  const deactivateShop = useCallback((shopId: string, input: ModerationInput) => {
    setAllShops((prev) => prev.map((s) => (s.id === shopId ? { ...s, status: 'inactive' as ShopStatus } : s)));
    logModeration('shop', shopId, 'deactivated', input);
  }, [logModeration]);

  const flagShop = useCallback((shopId: string, input: ModerationInput) => {
    setAllShops((prev) => prev.map((s) => (s.id === shopId ? { ...s, status: 'flagged' as ShopStatus } : s)));
    logModeration('shop', shopId, 'flagged', input);
  }, [logModeration]);

  const reactivateShop = useCallback((shopId: string, input?: ModerationInput) => {
    setAllShops((prev) => prev.map((s) => (s.id === shopId ? { ...s, status: 'active' as ShopStatus } : s)));
    logModeration('shop', shopId, 'reactivated', input);
  }, [logModeration]);

  const updateShopInfo = useCallback((shopId: string, edit: Partial<Pick<Shop, 'name' | 'description' | 'contact' | 'pickupAddress' | 'categoryFocus' | 'logo' | 'banner'>>) => {
    setAllShops((prev) => prev.map((s) => (s.id === shopId ? { ...s, ...edit } : s)));
  }, []);

  const cancelOrder = useCallback((orderId: string) => {
    setCancelledOrders((prev) => [...prev, orderId]);
  }, []);

  const refundOrder = useCallback((orderId: string) => {
    setRefundedOrders((prev) => [...prev, orderId]);
  }, []);

  const resolveIncident = useCallback((missionId: string) => {
    setResolvedIncidents((prev) => [...prev, missionId]);
  }, []);

  const markSellerPaid = useCallback((transactionId: string) => {
    setPayoutStatuses((prev) => ({ ...prev, [transactionId]: 'paid' }));
  }, []);

  const markDriverPaid = useCallback((driverId: string) => {
    setDriverPayoutStatuses((prev) => ({ ...prev, [driverId]: 'paid' }));
  }, []);

  const createShop = useCallback((input: NewShopInput): Shop => {
    const sellerId = generateIdentifier(input.name);
    const slug = input.name.toLowerCase().replace(/[^a-z0-9]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    const existingIds = new Set(allShops.map((s) => s.id));
    const id = !slug || existingIds.has(slug) ? `shop-${Date.now()}` : slug;
    const defaultLogo = 'https://images.pexels.com/photos/19816456/pexels-photo-19816456.jpeg?auto=compress&cs=tinysrgb&h=300&w=300&fit=crop';
    const defaultBanner = 'https://images.pexels.com/photos/8743972/pexels-photo-8743972.jpeg?auto=compress&cs=tinysrgb&h=400&w=900';
    const newShop: Shop = {
      id,
      name: input.name,
      logo: input.logo || defaultLogo,
      banner: input.banner || defaultBanner,
      description: input.description,
      categoryFocus: '—',
      contact: input.phone,
      pickupAddress: input.address,
      pickupEnabled: false,
      pickupDelay: '24h',
      deliveryEnabled: true,
      plan: 'standard',
      status: 'pending',
      sellerId,
      productCount: 0,
      orderCount: 0,
      followers: 0,
      rating: 0,
      reviewCount: 0,
      joinDate: new Date().toISOString().split('T')[0],
      weeklyGross: 0,
      yearlyNet: 0,
    };
    setAllShops((prev) => [...prev, newShop]);
    return newShop;
  }, [allShops]);

  const createDriver = useCallback((input: NewDriverInput): Driver => {
    const driverIdentifier = generateIdentifier(input.firstName);
    const newDriver: Driver = {
      id: `driver-${Date.now()}`,
      name: `${input.firstName} ${input.lastName}`.trim(),
      identifier: driverIdentifier,
      phone: input.phone,
      status: 'available',
      todayMissions: 0,
      completedToday: 0,
      weeklyDeliveries: 0,
      weeklyEarnings: 0,
      yearlyEarnings: 0,
      joinDate: new Date().toISOString().split('T')[0],
    };
    setAllDrivers((prev) => [...prev, newDriver]);
    return newDriver;
  }, []);

  const toggleDriverStatus = useCallback((driverId: string, status: 'active' | 'suspended') => {
    setAllDrivers((prev) => prev.map((d) => (d.id === driverId ? { ...d, status: status === 'active' ? 'available' : 'suspended' as const } : d)));
  }, []);

  // Build the effective product list (with status overrides)
  const allProducts: Product[] = sellerProducts.map((p) => ({
    ...p,
    status: productStatusUpdates[p.id] ?? p.status,
  }));

  // Build effective orders (with cancellation/refund overrides)
  const allOrders: Order[] = initialOrders.map((o) => {
    if (cancelledOrders.includes(o.id)) return { ...o, status: 'cancelled' as const };
    if (refundedOrders.includes(o.id)) return { ...o, status: 'refunded' as const };
    return o;
  });

  // Build effective transactions (with payout overrides)
  const allTransactions: Transaction[] = initialTransactions.map((t) => ({
    ...t,
    payout: payoutStatuses[t.id] ?? t.payout,
  }));

  // Derived driver mission lists — sourced from the real, Supabase-backed
  // driverVisibleMissions. RLS already only ever returns this driver's own
  // missions or still-unclaimed ones, so a non-null driverId here can only
  // mean "assigned to me".
  const driverMissions = driverVisibleMissions.filter((m) => Boolean(m.driverId));
  const activeMissions = driverMissions.filter((m) => m.step !== 'delivered');
  const availableMissions = driverVisibleMissions.filter((m) => !m.driverId);
  const completedMissions = driverMissions.filter((m) => m.step === 'delivered');

  const value: ProState = {
    role,
    authRestoring,
    authRestoreFailed,
    retryAuthRestore,
    abandonAuthRestore,
    identifier,
    name,
    route,
    navigate,
    login,
    logout,
    missions,
    acceptMission,
    advanceMission,
    advanceSubOrder,
    getSubOrderStatus,
    setProductStatus,
    productStatusUpdates,
    sellerProducts,
    addSellerProduct,
    updateSellerProduct,
    deleteSellerProduct,
    sellerShop,
    updateSellerShop,
    updateSellerPin,
    sellerSupabaseShopId,
    sellerShopIsOfficial,
    sellerMemberSections,
    verifySellerLogin,
    resendSellerConfirmationForLogin,
    signUpSellerAccount,
    continueAsSellerWithCurrentAccount,
    requestSellerPasswordReset: requestSellerPasswordResetAction,
    resendSellerConfirmationEmail,
    deleteSellerAccount,
    verifyAdminLogin,
    adminMfaChallenge,
    submitAdminMfaCode,
    adminScope,
    checkDriverUsername: checkDriverUsernameAction,
    createDriverPin: createDriverPinAction,
    signInDriverWithPin: signInDriverWithPinAction,
    sellerTransactions,
    driverAvailable,
    setDriverAvailable,
    driverVisibleMissions,
    isDriverMissionsLoading,
    driverActionError,
    clearDriverActionError,
    driverMissions,
    availableMissions,
    activeMissions,
    completedMissions,
    driverTransactions: initialDriverTransactions,
    collectParcel,
    startDelivery,
    completeDelivery,
    reportIncident,
    // Admin
    allOrders,
    allShops,
    allDrivers,
    allProducts,
    allTransactions,
    allDriverTransactions: initialDriverTransactions,
    cancelledOrders,
    refundedOrders,
    resolvedIncidents,
    payoutStatuses,
    driverPayoutStatuses,
    moderationHistory,
    getModerationHistory,
    getLatestModeration,
    validateProduct,
    refuseProduct,
    flagProduct,
    deactivateProduct,
    reactivateProduct,
    deactivateShop,
    flagShop,
    reactivateShop,
    updateShopInfo,
    cancelOrder,
    refundOrder,
    resolveIncident,
    markSellerPaid,
    markDriverPaid,
    createShop,
    createDriver,
    toggleDriverStatus,
  };

  return <ProContext.Provider value={value}>{children}</ProContext.Provider>;
}

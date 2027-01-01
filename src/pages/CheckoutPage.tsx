import GiftNote from '@/components/GiftNote';
import { cartGifts, orderItemName, readyText, slowItems } from '@/lib/productServiceCore';
import { trackCommerce } from '@/lib/tracking';
import { linesToTrackItems } from '@/lib/trackingItems';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { optionsLine, lineNeedsWaist, normalizeStoredWaist } from '@/lib/waistMeasure';
import { useApp, type Order, type ShopFulfillment, type DeliveryPreference, type DeliveryStepStatus, quartierToZone, deliveryWindows } from '@/store/AppContext';
import { formatFCFA, isRealCatalogId, getVariantPrice } from '@/data/products';
import { fabricSaleModeUnit, formatFabricQuantity } from '@/data/categories';
import PriceDisplay from '@/components/PriceDisplay';
import { getShop } from '@/data/shops';
import { fetchOpenPaymentMethods, selectedMethodId, visibleMethodIds, type OpenPaymentMethods } from '@/lib/paymentMethodsOpen';
import { paymentMethods as paymentMethodsData, cardPaymentMethod } from '@/data/payments';
import { fetchCardPaymentAvailable } from '@/lib/supabaseCardPayment';
import { createOrderInSupabase, recordOrderCgvConsent, type CreateOrderPayload, type CreateOrderShopFulfillmentInput, type CreatedOrderResult } from '@/lib/supabaseOrders';
import { previewPromotion, type AppliedPromotion, type PromotionPreview } from '@/lib/supabasePromotions';
import { isDiscountedLine, percentCodeNote, promoMessageForDisplay } from '@/shared/promoPercent';
import { reverseGeocode, type GeocodeResult } from '@/lib/geocoding';
import { useAddressSearch } from '@/lib/useAddressSearch';
import { fetchDeliveryFeeQuote, type DeliveryFeeQuote } from '@/lib/supabaseDeliveryFee';
import CheckoutSteps from '@/components/CheckoutSteps';
import AttentionNotice from '@/components/AttentionNotice';
import { goToProblem, useAttentionNotice } from '@/lib/useAttentionNotice';
import { REQUIRED_FIELD, fieldErrorsMessage, missingLocationMessage } from '@/lib/missingInfoCore';
import GoogleLocationPickerMap from '@/components/GoogleLocationPickerMap';
import PhoneField from '@/components/PhoneField';
import CustomerAuthPanel from '@/components/CustomerAuthPanel';
import { Check, Truck, Smartphone, Clock, Loader2, AlertCircle, AlertTriangle, MapPin, Navigation, Search, ArrowLeft, Gift, UserCheck, ChevronDown, Wallet, FileText, Lock, Zap, CreditCard } from 'lucide-react';
import SmartImage from '@/components/SmartImage';
import OrderToPay from '@/components/OrderToPay';
import { scrollToTopNow } from '@/lib/scrollTop';
import { placeTitle, type RecentDeliveryPlace } from '@/lib/recentDeliveryPlaces';
import { fetchRecentDeliveryPlaces } from '@/lib/supabaseRecentDeliveryPlaces';
import { fetchUrgentDeliveryOptions } from '@/lib/supabaseUrgentDelivery';
import { firstUrgentChoice, isUrgentChoiceOffered, urgentFeeOfRow, type UrgentDeliveryOptions } from '@/lib/urgentDelivery';
import { formatDeliveryDay, isNormalDeliveryDay, normalDayLabel, normalDeliveryDays } from '@/lib/deliveryDay';
import { isDeliverable, receptionOptions, shopReception } from '@/lib/receptionCore';
import ReceptionChoice, { ShopReceptionRow } from '@/components/checkout/ReceptionChoice';
import { lineStockIssue } from '@/lib/cartStock';
import { useGuestCheckout } from '@/lib/guestCheckout';
import { isUsablePhone } from '@/lib/guestCheckoutCore';
import { isValidEmail } from '@/lib/authErrors';
import { useOrderingStatus, ORDERING_CLOSED_TITLE, ORDERING_CLOSED_TEXT } from '@/lib/orderingStatus';
import { createInternationalOrder } from '@/lib/supabaseInternational';
import { intlOrderTotal } from '@/lib/intlCheckoutCore';
import { useIntlCheckout } from '@/components/international/useIntlCheckout';
import IntlPickupSelector, { IntlOrderRecap } from '@/components/international/IntlPickupSelector';
import { productPhoto } from '@/lib/colorPhotoCore';

const InfoSheet = lazy(() => import('@/components/info/InfoSheet'));

const paymentIcons: Record<string, typeof Smartphone> = { wave: Smartphone, orange_money: Smartphone, card: CreditCard };
// Logos des moyens de paiement (fournis par la propriétaire). Carte : icône en attendant les logos Visa / Mastercard.
const PAYMENT_LOGOS: Record<string, string> = { wave: '/paiement/wave.png', orange_money: '/paiement/orange-money.png' };
const paymentMethods = paymentMethodsData.map((p) => ({ ...p, icon: paymentIcons[p.id] ?? Smartphone }));
const cardOption = { ...cardPaymentMethod, icon: CreditCard };

// Mirrors create_order()'s own fixed amount — for display only. The real
// charge always comes back from the RPC's response.

// Reasonable draft of the checkout info form — never the payment method or
// anything order-specific — so a customer who refreshes or comes back
// later doesn't have to retype their name/phone/address every time. Kept
// even after a successful order, on purpose: it's exactly as useful for
// the next order. Silently no-ops if localStorage is unavailable.
const CHECKOUT_DRAFT_KEY = 'ezial-checkout-draft-v2';
// Ancien brouillon : « Plateau » y était écrit d'office, on le fait choisir de nouveau.
const OLD_DRAFT_KEY = 'ezial-checkout-draft-v1';
const chosenQuartier = (q: string | null | undefined): string => (q && q !== 'Plateau' ? q : '');
type CheckoutForm = { firstName: string; lastName: string; phone: string; email: string; quartier: string; landmark: string; instructions: string };

function loadDraftForm(): Partial<CheckoutForm> {
  try {
    const raw = localStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (raw) return JSON.parse(raw);
    const old = JSON.parse(localStorage.getItem(OLD_DRAFT_KEY) ?? '{}') as Partial<CheckoutForm>;
    return { ...old, quartier: chosenQuartier(old.quartier) };
  } catch {
    return {};
  }
}

function persistDraftForm(form: CheckoutForm): void {
  try {
    localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(form));
  } catch {
    // Ignore — the form still works for the current session.
  }
}

// Pastille de sélection des choix exclusifs (réception, préférence, paiement).
function Radio({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" className={`ml-auto flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border ${active ? 'border-burgundy' : 'border-ink/30'}`}>
      {active && <span className="h-2.5 w-2.5 rounded-full bg-burgundy" />}
    </span>
  );
}

// Shown instead of the checkout to a signed-out visitor: same two-choice
// shape as "Mon compte" (AccountEntryPage), then the shared login/signup
// panel. Signing in re-renders CheckoutPage signed-in, on the spot; a
// signup awaiting email confirmation comes back here via the confirmation
// link (resumeRouteAfterConfirmation).
function CheckoutAccountStep({ onBackToCart, onGuest }: { onBackToCart: () => void; /** Commande sans compte possible : le formulaire s'ouvre directement sur la connexion. */ onGuest?: () => void }) {
  const [authStep, setAuthStep] = useState<'entry' | 'login' | 'signup'>(onGuest ? 'login' : 'entry');
  if (authStep !== 'entry') {
    return (
      <div className="container-pro">
        <CustomerAuthPanel
          key={authStep}
          onBack={onGuest ?? (() => setAuthStep('entry'))}
          initialView={authStep}
          subtitle={authStep === 'login' ? 'Connectez-vous pour commander.' : 'Créez votre compte pour commander.'}
          resumeRouteAfterConfirmation="/checkout"
        />
        {onGuest && (
          <div className="mx-auto -mt-4 max-w-sm space-y-3 pb-10 text-center text-sm">
            <button type="button" onClick={() => setAuthStep(authStep === 'login' ? 'signup' : 'login')} className="font-medium text-burgundy hover:underline">{authStep === 'login' ? 'Créer un compte' : 'J’ai déjà un compte'}</button>
            <button type="button" onClick={onGuest} className="btn-outline w-full">Continuer sans compte</button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="container-pro">
      <div className="mx-auto max-w-sm py-10 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-burgundy/10 text-burgundy"><UserCheck size={26} /></div>
        <h1 className="font-display text-2xl font-semibold text-ink">Un compte pour commander</h1>
        <p className="mt-2 text-sm text-ink/55">Pour le suivi et la facture.</p>
        <div className="mt-8 flex flex-col gap-2.5">
          <button onClick={() => setAuthStep('signup')} className="btn-primary w-full">Créer mon compte</button>
          <button onClick={() => setAuthStep('login')} className="btn-outline w-full">J'ai déjà un compte</button>
          <button onClick={onBackToCart} className="mt-1 inline-flex items-center justify-center gap-1.5 text-sm font-medium text-ink/50 hover:text-ink"><ArrowLeft size={15} /> Retour au panier</button>
        </div>
      </div>
    </div>
  );
}

type DeliveryQuoteState =
  | { key: string; status: 'loading' }
  | { key: string; status: 'ready'; quote: DeliveryFeeQuote }
  | { key: string; status: 'toConfirm'; message: string };

// Erreur de create_order() liée au devis (absent, expiré, adresse ou panier changés) : on recalcule.
const DELIVERY_QUOTE_ERROR = /prix de livraison/i;

type LocationStatus = 'idle' | 'requesting' | 'granted' | 'denied' | 'unsupported';
type LocationMode = 'gps' | 'manual' | 'saved';

// Aperçu des offres, recalculé (avec un court délai) dès que le panier, la réception, le
// quartier ou les frais changent. Composant à part : ses hooks ne dépendent d'aucun
// retour anticipé de la page.
function PromotionPreviewSync({ previewKey, onResult }: { previewKey: string; onResult: (res: PromotionPreview) => void }) {
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const res = await previewPromotion(JSON.parse(previewKey));
      if (!cancelled) onResultRef.current(res);
    }, 500);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [previewKey]);
  return null;
}

export default function CheckoutPage() {
  const { cart, cartSubtotal, cartLotDiscount, clearCart, removeFromCart, navigate, addOrder, catalogProducts, customerUser, authLoading, startGuestCheckout } = useApp();
  const guestMode = useGuestCheckout(!authLoading && !customerUser);
  const [showLogin, setShowLogin] = useState(false);
  const [openingGuest, setOpeningGuest] = useState(false);
  const [guestError, setGuestError] = useState('');
  const ordering = useOrderingStatus();
  const orderingClosed = ordering?.open === false;
  // Article épuisé ou quantité au-delà du stock : paiement bloqué (create_order le refuse aussi).
  const hasStockIssue = cart.some((item) => lineStockIssue(catalogProducts.find((p) => p.id === item.productId), item, getShop(item.shopId)) !== null);
  const [step, setStep] = useState(0);
  // Chaque étape (Coordonnées → Livraison → Paiement) s'ouvre en haut de page : sans cela, on restait
  // en bas (là où se trouve le bouton « Continuer »), sur le pied de page, surtout sur iPhone.
  useEffect(() => { scrollToTopNow(); }, [step]);
  const [form, setForm] = useState<CheckoutForm>(() => ({ firstName: '', lastName: '', phone: '', email: '', quartier: '', landmark: '', instructions: '', ...loadDraftForm() }));
  const [preference, setPreference] = useState<DeliveryPreference>({ type: 'none' });
  // Livraison urgente : réutilise la préférence ci-dessus (jour + créneau) et
  // n'ajoute qu'un souhait. Options lues sur le serveur (créneaux encore
  // réalisables, supplément) ; null = option masquée (désactivée, aucun
  // créneau, ou migration pas encore exécutée).
  const [urgentOptions, setUrgentOptions] = useState<UrgentDeliveryOptions | null>(null);
  const [urgent, setUrgent] = useState(false);
  // Rien n'est coché d'avance (demande de la personne, 28 déc. 2026) : la cliente choisit, « Payer » le lui rappelle.
  const [chosenPayment, setChosenPayment] = useState<string | null>(null);
  const [paymentMissing, setPaymentMissing] = useState(false);
  const paymentSectionRef = useRef<HTMLDivElement>(null);
  // Wave / Orange Money : seulement les moyens ouverts (Wave reste masqué tant qu'il n'est pas activé).
  const [openMethods, setOpenMethods] = useState<OpenPaymentMethods | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchOpenPaymentMethods().then((m) => { if (alive) setOpenMethods(m); });
    return () => { alive = false; };
  }, [customerUser]);
  const shownMethods = useMemo(() => {
    const ids = visibleMethodIds(paymentMethods.map((p) => p.id), openMethods);
    return paymentMethods.filter((p) => ids.includes(p.id));
  }, [openMethods]);
  // Carte bancaire : proposée seulement si la base l'autorise pour ce client (interrupteur Admin + API Bictorys vérifiée).
  const [cardAvailable, setCardAvailable] = useState(false);
  // Vrai une fois la réponse reçue : le message « carte en cours d'activation » n'apparaît qu'ensuite (pas de clignotement).
  const [cardChecked, setCardChecked] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!customerUser) { setCardAvailable(false); setCardChecked(false); return; }
    void fetchCardPaymentAvailable().then((ok) => { if (alive) { setCardAvailable(ok); setCardChecked(true); } });
    return () => { alive = false; };
  }, [customerUser]);
  const payment = selectedMethodId([...shownMethods.map((p) => p.id), ...(cardAvailable ? ['card'] : [])], chosenPayment);
  const [shopFulfillments, setShopFulfillments] = useState<Record<string, 'delivery' | 'pickup'>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [processing, setProcessing] = useState(false);
  const [submitError, setSubmitError] = useState('');
  // Ce qui manque ou bloque : annoncé en haut de l'écran, en plus du champ entouré en rouge.
  const { notice, show: showNotice, hide: hideNotice } = useAttentionNotice();
  const clearError = (key: string) => setErrors((prev) => { if (!prev[key]) return prev; const next = { ...prev }; delete next[key]; return next; });
  const showErrors = (e: Record<string, string>) => {
    const text = fieldErrorsMessage(e);
    if (!text) { hideNotice(); return; }
    showNotice(text);
    const first = Object.keys(e)[0];
    goToProblem(`[data-field="${first}"]`, first !== 'location');
  };
  // Distinct from any marketing-opt-in checkbox elsewhere — this one only
  // ever means "j'ai lu et j'accepte les CGV", unchecked by default, and
  // the version + timestamp are recorded server-side via record_order_cgv_consent()
  // right after the order itself is created.
  // Conditions générales et page d'aide « Livraison » : ouvertes dans une fenêtre, sans quitter la commande.
  const [infoSheet, setInfoSheet] = useState<string | null>(null);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle');
  const [locationMode, setLocationMode] = useState<LocationMode>('gps');
  // Adresse trouvée (position, recherche, carte ou adresse déjà utilisée) : le message d'erreur n'a plus lieu d'être.
  useEffect(() => { if (location) hideNotice(); }, [location, hideNotice]);
  // Devis de livraison locale (calculate-delivery-fee, distances routières Google) : SEULE source
  // du prix de livraison affiché, et son quoteId est exigé par create_order(), qui facture
  // exactement ce devis. Rattaché à la clé (panier livré + position) pour laquelle il a été
  // calculé : un devis d'une autre position ou d'un autre panier n'est jamais affiché ni envoyé.
  const [deliveryQuoteState, setDeliveryQuoteState] = useState<DeliveryQuoteState | null>(null);
  // Incrémenté pour relancer un calcul (bouton « Recalculer », devis refusé par create_order).
  const [quoteRetry, setQuoteRetry] = useState(0);

  // Gift order — kept out of the persisted draft on purpose (recipient
  // details are typically one-off, unlike the buyer's own info). When
  // active, the recipient's own address/landmark replace the buyer's for
  // delivery purposes; the buyer's firstName/lastName/phone/email are never
  // touched.
  const [isGift, setIsGift] = useState(false);
  const [giftRecipientName, setGiftRecipientName] = useState('');
  const [giftRecipientPhone, setGiftRecipientPhone] = useState('');
  const [giftRecipientLandmark, setGiftRecipientLandmark] = useState('');
  const [giftShowBuyerName, setGiftShowBuyerName] = useState(false);
  const [giftMessage, setGiftMessage] = useState('');

  // Promo code — this preview is purely for display; create_order() always
  // re-validates and recomputes the discount itself server-side, so a code
  // that becomes invalid between the preview and payment is simply rejected
  // there, never silently trusted here.
  // Une seule offre par commande : le code saisi (promoCode), sinon la meilleure
  // campagne automatique en cours. Montants calculés par le serveur (aperçu).
  const [promoInput, setPromoInput] = useState('');
  const [promoCode, setPromoCode] = useState<string | null>(null);
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromotion | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [promoError, setPromoError] = useState('');

  // Manual address search — no raw coordinate is ever shown to the
  // customer; selectedLabel is the reverse-geocoded human-readable form of
  // wherever the map/search lands on, and the only address text sent with
  // the order (there's no separate manually-typed address field anymore).
  const [manualAdjusted, setManualAdjusted] = useState(false);
  const addressSearch = useAddressSearch();
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [resolvingAddress, setResolvingAddress] = useState(false);

  useEffect(() => { persistDraftForm(form); }, [form]);

  // Retrait GP (expédition internationale) : invisible tant que la base ne propose pas l'offre.
  const intl = useIntlCheckout({ enabled: !!customerUser, cart, buyerName: `${form.firstName} ${form.lastName}`.trim(), buyerPhone: form.phone });
  const [intlShowErrors, setIntlShowErrors] = useState(false);

  // Adresses déjà utilisées (comme sur Uber) : reprises des commandes passées du client.
  // La plus récente est proposée d'office ; le client peut toujours en changer.
  const [recentPlaces, setRecentPlaces] = useState<RecentDeliveryPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState(-1);
  const applySavedPlace = (index: number, places: RecentDeliveryPlace[] = recentPlaces) => {
    const place = places[index];
    if (!place) return;
    setSelectedPlace(index);
    setLocationMode('saved');
    setLocation({ lat: place.lat, lng: place.lng });
    setSelectedLabel(place.label);
    setManualAdjusted(false);
    setForm((prev) => ({
      ...prev,
      landmark: place.landmark || prev.landmark,
      instructions: place.instructions || prev.instructions,
    }));
  };
  useEffect(() => {
    if (!customerUser?.id) return;
    let cancelled = false;
    void fetchRecentDeliveryPlaces(customerUser.id).then((places) => {
      if (cancelled || places.length === 0) return;
      setRecentPlaces(places);
      // Proposée d'office seulement si aucune position n'a encore été choisie (et pas pour un cadeau).
      if (!location && !isGift) applySavedPlace(0, places);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerUser?.id]);
  // Cadeau : l'adresse est celle du destinataire, jamais une adresse enregistrée de l'acheteur.
  useEffect(() => {
    if (isGift && locationMode === 'saved') {
      setSelectedPlace(-1);
      setLocation(null);
      setSelectedLabel(null);
      setLocationMode('gps');
    }
  }, [isGift, locationMode]);

  // Prefill from the connected profile — these fields were already given at
  // signup, so the account's own values take priority over a stale draft
  // (e.g. leftover test input from a previous, unfinished checkout) and only
  // fall back to the draft/blank when the account itself has nothing on
  // file. Runs once when the profile loads; the customer can still edit any
  // of it before paying.
  useEffect(() => {
    if (!customerUser) return;
    setForm((prev) => ({
      ...prev,
      firstName: customerUser.firstName || prev.firstName,
      lastName: customerUser.lastName || prev.lastName,
      phone: customerUser.phone || prev.phone,
      email: customerUser.email || prev.email,
      quartier: prev.quartier || chosenQuartier(customerUser.quartier),
      landmark: customerUser.landmark || prev.landmark,
    }));
  }, [customerUser]);

  // A minimal, self-contained echo of the delivery-shop-ids-in-cart
  // computation further down (which needs shopsInCart, only built after
  // the early returns below) — hooks can never be conditional, so this
  // quote-fetching effect has to live above those returns, keyed off
  // values already available from cart/shopFulfillments alone.
  const earlyDeliveryShopIds = [...new Set(
    cart.filter((i) => (shopFulfillments[i.shopId] ?? 'delivery') === 'delivery').map((i) => i.shopId),
  )];
  const earlyDeliveryProductIds = [...new Set(
    cart.filter((i) => (shopFulfillments[i.shopId] ?? 'delivery') === 'delivery' && isRealCatalogId(i.productId)).map((i) => i.productId),
  )];
  const earlyDeliveryShopIdsKey = `${earlyDeliveryShopIds.slice().sort().join(',')}|${earlyDeliveryProductIds.slice().sort().join(',')}`;

  // Clé du devis attendu : boutiques/produits livrés + position exacte du client (create_order
  // compare la position du devis à celle de la commande). null = aucun devis à demander.
  const deliveryQuoteKey = !intl.active && earlyDeliveryShopIds.length > 0 && location
    ? `${earlyDeliveryShopIdsKey}@${location.lat},${location.lng}`
    : null;

  useEffect(() => {
    if (!deliveryQuoteKey || !location) { setDeliveryQuoteState(null); return; }
    let cancelled = false;
    setDeliveryQuoteState({ key: deliveryQuoteKey, status: 'loading' });
    // Délai court : un glissement sur la carte produit plusieurs positions de suite ; seule celle
    // où le client s'arrête déclenche un appel à Google.
    const timer = setTimeout(() => {
      void fetchDeliveryFeeQuote(earlyDeliveryShopIds, location.lat, location.lng, earlyDeliveryProductIds).then((res) => {
        if (cancelled) return;
        setDeliveryQuoteState('toConfirm' in res
          ? { key: deliveryQuoteKey, status: 'toConfirm', message: res.message }
          : { key: deliveryQuoteKey, status: 'ready', quote: res });
      });
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryQuoteKey, quoteRetry]);

  // Relu à l'ouverture des étapes Livraison et Paiement : un créneau dont
  // l'heure limite vient de passer disparaît avant que le client ne paie.
  useEffect(() => {
    if (step === 0) return;
    let cancelled = false;
    void fetchUrgentDeliveryOptions().then((options) => {
      if (!cancelled) setUrgentOptions(options);
    });
    return () => { cancelled = true; };
  }, [step]);

  // Le créneau urgent choisi n'est plus proposé : on reprend le premier
  // créneau encore réalisable, ou on revient à « Dès que possible ».
  useEffect(() => {
    if (!urgent || isUrgentChoiceOffered(urgentOptions, preference.date, preference.window)) return;
    const first = firstUrgentChoice(urgentOptions);
    if (first) setPreference({ type: 'preferred', ...first });
    else { setUrgent(false); setPreference({ type: 'none' }); }
  }, [urgent, urgentOptions, preference.date, preference.window]);

  const hasMockItem = cart.some((item) => !isRealCatalogId(item.productId));

  // Début de commande (une seule fois par visite de cette page).
  const beginCheckoutSent = useRef(false);
  const shippingSent = useRef(false);
  useEffect(() => {
    if (beginCheckoutSent.current || cart.length === 0 || catalogProducts.length === 0) return;
    beginCheckoutSent.current = true;
    trackCommerce({ type: 'begin_checkout', items: linesToTrackItems(cart, catalogProducts), coupon: promoCode ?? undefined });
  }, [cart, catalogProducts, promoCode]);

  if (cart.length === 0) {
    return <div className="container-pro py-20 text-center"><OrderToPay /><p className="text-sm text-ink/60">Votre panier est vide</p><button onClick={() => navigate('/')} className="btn-primary mt-4">Découvrir les produits</button></div>;
  }

  // Un produit de démonstration Ezial n'existe pas dans Supabase — aucune
  // commande réelle ne peut jamais le référencer. On bloque tout le
  // parcours plutôt que de le retirer nous-mêmes ou de l'ignorer en
  // silence.
  if (hasMockItem) {
    return (
      <div className="container-pro py-20 text-center max-w-md mx-auto">
        <AlertTriangle size={42} className="mx-auto text-burgundy" />
        <p className="mt-4 text-sm text-ink/70">Retirez les produits de démonstration de votre panier pour commander.</p>
        <button onClick={() => navigate('/panier')} className="btn-primary mt-6">Retourner au panier</button>
      </div>
    );
  }

  // Un compte est obligatoire pour commander : c'est lui qui permet de
  // recevoir la facture et de suivre la commande. create_order() refuse de
  // toute façon un appel sans session côté serveur ; cet écran l'explique
  // avant, sans jamais toucher au panier (localStorage).
  if (authLoading) {
    return <div className="container-pro flex justify-center py-20"><Loader2 size={24} className="animate-spin text-ink/40" /></div>;
  }
  if (!customerUser) {
    if (guestMode === 'checking') return <div className="container-pro flex justify-center py-20"><Loader2 size={24} className="animate-spin text-ink/40" /></div>;
    if (guestMode === 'closed') return <CheckoutAccountStep onBackToCart={() => navigate('/panier')} />;
    if (showLogin) return <CheckoutAccountStep onBackToCart={() => navigate('/panier')} onGuest={() => setShowLogin(false)} />;
    // Sinon : le formulaire ci-dessous s'ouvre tout de suite ; la session invitée est créée au premier « Continuer ».
  }

  const shopIdsInCart = [...new Set(cart.map((i) => i.shopId))];
  const shopsInCart = shopIdsInCart.map((id) => getShop(id)).filter((s): s is NonNullable<typeof s> => Boolean(s)).map((s) => ({ ...s, deliverable: isDeliverable(s) }));

  // Retrait GP : toutes les boutiques sont collectées par Ezial (le serveur fixe lui-même la réception) ;
  // aucun élément de la livraison à Dakar (position, créneau, urgence) ne s'applique ; le cadeau, lui, est accepté.
  const isGp = intl.active;
  const getShopFulfillment = (shopId: string): 'delivery' | 'pickup' => (isGp ? 'delivery' : shopReception(shopsInCart.find((s) => s.id === shopId), shopFulfillments[shopId]));

  const hasDeliveryShops = !isGp && shopsInCart.some((s) => getShopFulfillment(s.id) === 'delivery');
  // Articles à préparer sur plusieurs jours : pas de livraison urgente, et premier jour proposé selon leur délai.
  const slow = slowItems(cart.filter((i) => getShopFulfillment(i.shopId) === 'delivery').map((i) => catalogProducts.find((p) => p.id === i.productId)));
  const urgentOffer = slow.names.length > 0 ? null : urgentOptions;
  const slowNote = slow.names.length > 0 && hasDeliveryShops ? `${slow.names.join(', ')} : ${slow.readyDays > 1 ? readyText(slow.readyDays) : 'préparation sur quelques jours'}.` : '';

  // « Comment recevoir votre commande ? » : le retrait n'apparaît que si la boutique l'accepte.
  const reception = receptionOptions(shopsInCart);
  const allPickup = !isGp && shopsInCart.length > 0 && !hasDeliveryShops;

  // Prix de livraison : UNIQUEMENT le devis serveur calculé pour ce panier et cette position.
  // Jamais d'estimation à vol d'oiseau ni de tarif sur 0 km : sans devis, le prix reste « à
  // confirmer » et la commande avec livraison locale est bloquée (create_order l'exige aussi).
  const currentQuoteState = deliveryQuoteState && deliveryQuoteState.key === deliveryQuoteKey ? deliveryQuoteState : null;
  const deliveryQuote = hasDeliveryShops && currentQuoteState?.status === 'ready' ? currentQuoteState.quote : null;
  const deliveryFeeKnown = deliveryQuote !== null;
  const deliveryQuoteLoading = hasDeliveryShops && !!location && !deliveryFeeKnown && currentQuoteState?.status !== 'toConfirm';
  const deliveryToConfirmReason = !hasDeliveryShops || deliveryFeeKnown || deliveryQuoteLoading
    ? null
    : !location
      ? 'Indiquez votre adresse pour calculer le prix.'
      : currentQuoteState?.status === 'toConfirm' ? currentQuoteState.message : 'Itinéraire indisponible pour le moment.';
  const deliveryFeeText = !hasDeliveryShops
    ? 'Gratuit'
    : deliveryQuote
      ? formatFCFA(deliveryQuote.feeFcfa)
      : deliveryQuoteLoading ? 'Calcul…' : 'À confirmer';
  const estimatedDeliveryFee = deliveryQuote ? deliveryQuote.feeFcfa : 0;
  const deliveryBlocked = hasDeliveryShops && !deliveryFeeKnown;
  const retryDeliveryQuote = () => setQuoteRetry((n) => n + 1);
  const promoDiscount = appliedPromo?.productDiscount ?? 0;
  // La livraison offerte n'est déduite que d'un prix connu (devis serveur).
  // Elle est plafonnée aux frais de livraison : le supplément urgent n'est jamais offert.
  const deliveryDiscount = hasDeliveryShops && deliveryFeeKnown ? Math.min(appliedPromo?.deliveryDiscount ?? 0, estimatedDeliveryFee) : 0;
  // Urgence seulement avec au moins une boutique livrée (jamais pour un retrait seul).
  const urgentActive = urgent && hasDeliveryShops && urgentOffer !== null;
  const estimatedUrgentFee = urgentActive && urgentOffer ? urgentOffer.fee : 0;
  const estimatedTotal = Math.max(0, cartSubtotal + estimatedDeliveryFee + estimatedUrgentFee - promoDiscount - deliveryDiscount);
  // Retrait GP : produits − remises + frais d'expédition calculés par le serveur (jamais de frais Dakar).
  // Code de test interne : expédition Retrait GP offerte (la base fait de même dans create_international_order).
  const intlShippingOffered = appliedPromo?.freeInternationalShipping === true;
  const intlTotal = intlOrderTotal(cartSubtotal, promoDiscount, intlShippingOffered ? 0 : intl.quote?.priceXof ?? null);
  const intlLines = cart.map((item, i) => ({
    key: `${item.productId}-${item.variantId ?? ''}-${i}`,
    cartIndex: i,
    productId: item.productId,
    name: catalogProducts.find((cp) => cp.id === item.productId)?.name ?? item.productName ?? 'Article',
  }));
  const intlBlock = isGp ? intl.blockReason : null;
  const todayDakar = new Date().toISOString().slice(0, 10); // Dakar = UTC toute l'année
  const urgentDayLabel = (date: string) => (date === todayDakar ? `Aujourd'hui (${formatDeliveryDay(date)})` : formatDeliveryDay(date));
  const urgentDay = urgentOffer?.days.find((d) => d.date === preference.date) ?? null;

  const chooseUrgent = () => {
    const first = firstUrgentChoice(urgentOffer);
    if (!first) return;
    setUrgent(true);
    setPreference({ type: 'preferred', ...first });
  };

  // Données envoyées à l'aperçu : jamais de prix (le serveur les relit).
  const previewInput = (code: string | null) => ({
    items: cart.map((item) => ({ productId: item.productId, variantId: item.variantId ?? null, quantity: item.quantity, selectedOptions: item.variants })),
    shopFulfillments: Object.fromEntries(shopsInCart.map((shop) => [shop.id, { type: getShopFulfillment(shop.id) }])),
    neighborhood: form.quartier,
    promoCode: code ?? undefined,
    deliveryFeeEstimate: hasDeliveryShops ? estimatedDeliveryFee : 0,
    cartSubtotal,
  });
  const previewKey = JSON.stringify(previewInput(promoCode));

  // Résultat de l'aperçu recalculé (voir PromotionPreviewSync) : campagne automatique
  // éventuelle, ou montant du code déjà appliqué.
  const handlePreviewResult = (res: PromotionPreview) => {
    if (!res.valid && promoCode) {
      // Le code ne s'applique plus (panier modifié, quartier…) : on l'explique et on le retire.
      setPromoError(promoMessageForDisplay(res.message) ?? 'Ce code ne s’applique plus.');
      setPromoCode(null);
      return;
    }
    setAppliedPromo(res.valid ? res.applied : null);
  };

  const handleApplyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code || promoChecking) return;
    setPromoError('');
    setPromoChecking(true);
    const result = await previewPromotion(previewInput(code));
    setPromoChecking(false);
    if (!result.valid || !result.applied) { setPromoError(promoMessageForDisplay(result.message) ?? 'Code promo invalide.'); return; }
    setPromoCode(result.applied.code ?? code);
    setAppliedPromo(result.applied);
  };

  const handleRemovePromo = () => {
    setPromoCode(null);
    setAppliedPromo(null);
    setPromoInput('');
    setPromoError('');
  };

  const promoLabel = appliedPromo ? (appliedPromo.code ? `Code ${appliedPromo.code}` : appliedPromo.name || 'Offre Ezial') : '';
  // Code en pourcentage : les articles déjà en promotion gardent leur prix promo (même règle que le serveur,
  // src/shared/promoPercent.js) ; on le dit quand le panier en contient.
  const promoPercentNote = appliedPromo ? percentCodeNote(appliedPromo.kind, cart.map((item) => {
    const p = catalogProducts.find((cp) => cp.id === item.productId);
    const unitOld = p ? getVariantPrice(p, item.variants).oldPrice : undefined;
    return { discounted: !!p && isDiscountedLine({ unitPrice: item.unitPrice ?? p.price, originalUnitPrice: unitOld ?? null }) };
  })) : '';

  const validateContactInfo = () => {
    const e: Record<string, string> = {};
    if (!form.firstName.trim()) e.firstName = REQUIRED_FIELD;
    if (!form.lastName.trim()) e.lastName = REQUIRED_FIELD;
    if (!form.phone.trim()) e.phone = REQUIRED_FIELD;
    else if (!isUsablePhone(form.phone)) e.phone = 'Numéro incomplet : le livreur en a besoin pour vous appeler.';
    if (form.email.trim() && !isValidEmail(form.email)) e.email = 'Adresse email invalide.';
    setErrors(e);
    showErrors(e);
    return Object.keys(e).length === 0;
  };

  const continueFromContact = async () => {
    if (!validateContactInfo() || openingGuest) return;
    if (!customerUser) {
      setGuestError('');
      setOpeningGuest(true);
      const r = await startGuestCheckout({ firstName: form.firstName, lastName: form.lastName, phone: form.phone });
      setOpeningGuest(false);
      if (r.error) { setGuestError(r.error); showNotice(r.error); return; }
    }
    setStep(1);
  };

  const validateDeliveryInfo = () => {
    const e: Record<string, string> = {};
    if (hasDeliveryShops && !form.quartier) e.quartier = REQUIRED_FIELD;
    if (hasDeliveryShops && !location) e.location = missingLocationMessage(locationStatus);
    if (isGift) {
      if (!giftRecipientName.trim()) e.giftRecipientName = REQUIRED_FIELD;
      if (!giftRecipientPhone.trim()) e.giftRecipientPhone = REQUIRED_FIELD;
    }
    if (urgentActive && !isUrgentChoiceOffered(urgentOffer, preference.date, preference.window)) {
      e.urgent = 'Créneau plus disponible : choisissez-en un autre.';
    }
    // Page restée ouverte après minuit : le jour choisi n'est plus proposé.
    if (hasDeliveryShops && preference.type === 'preferred' && !urgentActive && !isNormalDeliveryDay(preference.date, undefined, slow.readyDays)) {
      e.day = 'Ce jour n’est plus disponible : choisissez-en un autre.';
      setPreference({ ...preference, date: normalDeliveryDays(undefined, undefined, slow.readyDays)[0] });
    }
    setErrors(e);
    showErrors(e);
    return Object.keys(e).length === 0;
  };

  // Position du LIVREUR jamais utilisée ici — c'est la position de
  // l'appareil du client au moment du checkout qui sert de point de
  // livraison. Approximation MVP assumée : voir le message affiché dans
  // l'étape "Réception". Aucune coordonnée n'est jamais inventée si
  // l'accès est refusé ou indisponible.
  const requestLocation = () => {
    if (!('geolocation' in navigator)) { setLocationStatus('unsupported'); showNotice(missingLocationMessage('unsupported')); return; }
    setLocationStatus('requesting');
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }); setLocationStatus('granted'); },
      () => { setLocationStatus('denied'); showNotice(missingLocationMessage('denied')); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const openManualLocationMode = () => {
    setSelectedPlace(-1);
    setManualAdjusted(false);
    setSelectedLabel(null);
    addressSearch.reset();
    setLocationMode('manual');
  };

  const applySearchResult = (result: GeocodeResult) => {
    setLocation({ lat: result.lat, lng: result.lng });
    setSelectedLabel(result.label);
    setManualAdjusted(false);
    addressSearch.clearResults();
    addressSearch.setQuery('');
  };

  const handleMapPick = (lat: number, lng: number) => {
    // The clicked/dragged point is always the real source of truth for
    // delivery, immediately — reverse geocoding below only fills in a
    // human-readable label for it, never changes the coordinates.
    setLocation({ lat, lng });
    setManualAdjusted(true);
    setSelectedLabel(null);
    setResolvingAddress(true);
    reverseGeocode(lat, lng).then((label) => {
      setResolvingAddress(false);
      setSelectedLabel(label);
    });
  };

  const mapToLocalOrder = (result: CreatedOrderResult): Order => {
    const fulfillments: ShopFulfillment[] = result.shops.map((s) => ({
      shopId: s.shop_id,
      orderShopId: s.id,
      type: s.fulfillment_type,
      deliveryFee: 0, // frais consolidé au niveau de la commande, jamais par boutique
      pickupCode: s.pickup_code ?? undefined,
      status: 'preparing',
      pickupStatus: s.fulfillment_type === 'pickup' ? 'preparing' : undefined,
    }));
    return {
      // order_number généré par create_order() — jamais localement.
      id: result.order.order_number,
      supabaseOrderId: result.order.id,
      date: result.order.created_at,
      customer: form,
      items: result.items.map((it) => ({
        productId: it.product_id,
        shopId: it.shop_id,
        quantity: it.quantity,
        variants: it.selected_options ?? {},
        unitPrice: it.unit_price,
        variantId: it.variant_id ?? undefined,
        waistCm: normalizeStoredWaist(it.waist_cm),
        // Snapshotted now, from the live catalog, so this line still shows
        // its real name later even if the product is archived by then.
        productName: orderItemName(it.product_name, catalogProducts.find((cp) => cp.id === it.product_id)?.name),
      })),
      subtotal: result.order.products_subtotal,
      discount: result.order.discount_amount ?? 0,
      delivery: result.order.delivery_fee,
      deliveryDiscount: (result.order as { delivery_discount?: number | null }).delivery_discount ?? 0,
      urgentFee: urgentFeeOfRow(result.order),
      total: result.order.total_amount,
      shopFulfillments: fulfillments,
      preference: hasDeliveryShops ? preference : undefined,
      payment: payment ?? String(result.order.payment_method ?? ''),
      status: (result.order.status as DeliveryStepStatus) ?? 'confirmed',
      paymentStatus: result.order.payment_status as Order['paymentStatus'],
      paymentRequired: result.order.payment_required === true,
      paymentDeadline: (result.order.payment_deadline as string | null | undefined) ?? null,
      paymentGraceUntil: (result.order.payment_grace_until as string | null | undefined) ?? null,
      orderStatus: result.order.status,
    };
  };

  const failSubmit = (text: string) => { setSubmitError(text); showNotice(text); };

  const placeOrder = async () => {
    if (orderingClosed) { failSubmit(ORDERING_CLOSED_TEXT); return; }
    // Baya : la mesure est obligatoire (le serveur la revérifie dans create_order).
    if (cart.some((item) => lineNeedsWaist(item, catalogProducts.find((cp) => cp.id === item.productId)))) {
      failSubmit('Tour de taille de la baya manquant : corrigez-le dans le panier.');
      return;
    }
    if (isGp && intlBlock) { failSubmit(intlBlock); return; }
    if (hasDeliveryShops && !location) {
      failSubmit('Position manquante : activez la localisation ou choisissez le retrait.');
      return;
    }
    if (hasDeliveryShops && !deliveryQuote) {
      failSubmit('Livraison à confirmer : vérifiez votre adresse.');
      return;
    }
    setSubmitError('');
    if (!payment) {
      setPaymentMissing(true);
      showNotice('Choisissez votre moyen de paiement pour continuer.');
      paymentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setProcessing(true);
    trackCommerce({ type: 'add_payment_info', items: linesToTrackItems(cart, catalogProducts), paymentType: payment });
    // finally garantit que "processing" ne reste jamais bloqué, y compris
    // sur une exception inattendue — le panier n'est jamais vidé tant que
    // la commande n'est pas réellement créée dans Supabase.
    try {
      const shopFulfillmentsPayload: Record<string, CreateOrderShopFulfillmentInput> = {};
      for (const shop of shopsInCart) {
        const type = getShopFulfillment(shop.id);
        shopFulfillmentsPayload[shop.id] = {
          type,
          date: type === 'delivery' && preference.type === 'preferred' ? preference.date ?? null : null,
          window: type === 'delivery' && preference.type === 'preferred' ? preference.window ?? null : null,
        };
      }

      // Jamais de prix, sous-total, réduction, frais de livraison ou total
      // dans ce payload — create_order() relit tout depuis Supabase.
      const payload: CreateOrderPayload = {
        customerId: customerUser?.id ?? null,
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        neighborhood: form.quartier,
        // Cadeau : la destination réelle du colis est celle du destinataire,
        // jamais celle de l'acheteur — firstName/lastName/phone/email
        // au-dessus restent toujours ceux de l'acheteur.
        // No manual address field anymore — the map (search or pin drop) is
        // the single source of truth for where to deliver; selectedLabel is
        // its reverse-geocoded human-readable form, when one was resolved.
        deliveryAddress: selectedLabel?.trim() || undefined,
        deliveryNotes: isGift
          ? (giftRecipientLandmark.trim() ? `Point de repère : ${giftRecipientLandmark.trim()}` : undefined)
          : [form.landmark.trim() && `Point de repère : ${form.landmark.trim()}`, form.instructions.trim()].filter(Boolean).join('. ') || undefined,
        latitude: hasDeliveryShops ? location?.lat ?? null : null,
        longitude: hasDeliveryShops ? location?.lng ?? null : null,
        // Devis de livraison locale : create_order() facture exactement ce devis (même position,
        // mêmes adresses de collecte) et refuse la commande sans devis valide.
        deliveryQuoteId: hasDeliveryShops ? deliveryQuote?.quoteId : undefined,
        preferredDeliveryDate: hasDeliveryShops && preference.type === 'preferred' ? preference.date ?? null : null,
        preferredDeliverySlot: hasDeliveryShops && preference.type === 'preferred' ? preference.window ?? null : null,
        // Retrait GP : Wave, Orange Money ou carte, comme à Dakar (le serveur n'accepte que ces trois-là).
        paymentMethod: payment,
        isGift,
        giftRecipientName: isGift ? giftRecipientName.trim() : undefined,
        giftRecipientPhone: isGift ? giftRecipientPhone.trim() : undefined,
        giftShowBuyerName: isGift ? giftShowBuyerName : undefined,
        giftMessage: isGift ? (giftMessage.trim() || undefined) : undefined,
        promoCode: promoCode ?? undefined,
        // Seulement le souhait : le serveur fixe le supplément et revérifie le créneau.
        ...(urgentActive ? { urgentDelivery: true } : {}),
        shopFulfillments: shopFulfillmentsPayload,
        items: cart.map((item) => ({
          productId: item.productId,
          variantId: item.variantId ?? null,
          selectedOptions: item.variants,
          ...(item.waistCm !== undefined ? { waistCm: item.waistCm } : {}),
          quantity: item.quantity,
        })),
      };

      // Retrait GP : même payload ; la base ignore les champs de Dakar et recalcule le prix.
      const outcome = isGp
        ? await createInternationalOrder(payload as unknown as Record<string, unknown>, intl.orderInput()) as { result: CreatedOrderResult } | { error: string }
        : await createOrderInSupabase(payload);
      if ('error' in outcome) {
        // Message de la base affiché tel quel ; devis refusé (absent, expiré, adresse ou panier
        // changés) : nouveau calcul automatique.
        failSubmit(outcome.error);
        // Trop de commandes en attente : on l'amène à la commande à payer (affichée en haut de la page) au lieu de la bloquer.
        if (/commandes à payer/.test(outcome.error)) goToProblem('[data-order-to-pay]');
        if (!isGp && hasDeliveryShops && DELIVERY_QUOTE_ERROR.test(outcome.error)) retryDeliveryQuote();
        return;
      }

      const order = isGp
        ? { ...mapToLocalOrder(outcome.result), preference: undefined }
        : mapToLocalOrder(outcome.result);
      // Best-effort: the order itself is already placed by this point, so a
      // failure here is never shown as a checkout error — it would just
      // mean cgv_accepted_at stays null for this order, visible to an admin
      // reviewing it later, not a reason to alarm the customer.
      if (outcome.result.order.id) void recordOrderCgvConsent(outcome.result.order.id);
      addOrder(order);
      clearCart();
      // La commande REMPLACE la page de paiement : en revenant de Wave ou Max It, la cliente retombe sur sa commande à
      // payer. Avant (28 déc. 2026, commande 103), le navigateur sautait la commande et montrait un panier vide.
      navigate(`/commande/${order.id}`, { replace: true });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Une erreur est survenue. Réessayez.');
    } finally {
      setProcessing(false);
    }
  };

  // Étape « Livraison » validée : mode de livraison choisi (une fois par visite). Aucune adresse n'est envoyée.
  const trackShippingStep = () => {
    if (shippingSent.current) return;
    shippingSent.current = true;
    trackCommerce({ type: 'add_shipping_info', items: linesToTrackItems(cart, catalogProducts), shippingTier: isGp ? 'retrait_gp' : hasDeliveryShops ? 'livraison' : 'retrait_boutique' });
  };

  const steps = [
    { id: 'info', label: 'Coordonnées' },
    { id: 'delivery', label: 'Livraison' },
    { id: 'payment', label: 'Paiement' },
  ];

  // Pickup-only shops (to show pickup cards)

  // --- Présentation seulement : le récapitulatif est construit une fois et
  // réutilisé (colonne latérale sur ordinateur, bloc complet à l'étape Paiement
  // sur mobile ; rien en haut des étapes Coordonnées et Livraison). Mêmes données, mêmes
  // montants, mêmes libellés que précédemment.
  const summaryLines = cart.map((item, i) => {
    const p = catalogProducts.find((cp) => cp.id === item.productId);
    if (!p) return null;
    const price = item.unitPrice ?? p.price;
    const shop = getShop(item.shopId);
    const { oldPrice: unitOldPrice } = getVariantPrice(p, item.variants);
    return (
      <div key={i} className="flex gap-3">
        <SmartImage src={productPhoto(p, item.variants)} alt="" className="h-[72px] w-[58px] flex-shrink-0 rounded-md object-cover" />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[13px] font-medium leading-snug text-ink">{p.name}</p>
          {optionsLine(item.variants, item.waistCm) && (<p className="mt-0.5 text-xs text-ink/55">{optionsLine(item.variants, item.waistCm)}</p>)}
          <p className="text-xs text-ink/55">Quantité : {p.saleMode ? `${formatFabricQuantity(item.quantity)} ${fabricSaleModeUnit[p.saleMode]}` : item.quantity}</p>
          {shop && <p className="mt-0.5 text-[11px] text-ink/40">Vendu par {shop.name}</p>}
          {/* Le prix reste dans la colonne du texte : en promo (prix, ancien prix
              barré et pastille) il ne doit pas écraser le nom ni les détails. */}
          <div className="mt-1.5"><PriceDisplay price={price * item.quantity} oldPrice={unitOldPrice ? unitOldPrice * item.quantity : undefined} size="sm" /></div>
        </div>
      </div>
    );
  });

  const giftSection = (
          <div className="space-y-3">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input type="checkbox" className="h-4 w-4 rounded-[2px] border-ink/30 text-burgundy focus:ring-burgundy/30" checked={isGift} onChange={(e) => setIsGift(e.target.checked)} />
              <span className="flex items-center gap-1.5 text-sm font-medium text-ink"><Gift size={15} className="text-ink/50" /> C’est un cadeau</span>
            </label>

            {isGift && (
              <div className="fade-in space-y-4 rounded-lg border border-ink/15 bg-cream/50 p-4">
                <div data-field="giftRecipientName">
                  <label className="co-label">Nom du destinataire</label>
                  <input className={`co-input ${errors.giftRecipientName ? 'to-fix-input' : ''}`} value={giftRecipientName} onChange={(e) => { setGiftRecipientName(e.target.value); setErrors((prev) => { const next = { ...prev }; delete next.giftRecipientName; return next; }); }} />
                  {errors.giftRecipientName && <p className="to-fix-text mt-1">{errors.giftRecipientName}</p>}
                </div>
                <div data-field="giftRecipientPhone">
                  <label className="co-label">Téléphone du destinataire</label>
                  <div className={`co-phone ${errors.giftRecipientPhone ? 'to-fix-input' : ''}`}><PhoneField className="co-input" value={giftRecipientPhone} onChange={(v) => { setGiftRecipientPhone(v); setErrors((prev) => { const next = { ...prev }; delete next.giftRecipientPhone; return next; }); }} /></div>
                  {errors.giftRecipientPhone && <p className="to-fix-text mt-1">{errors.giftRecipientPhone}</p>}
                </div>
                {!isGp && (
                  <div>
                    <label className="co-label">Point de repère <span className="normal-case tracking-normal text-ink/40">(optionnel)</span></label>
                    <input className="co-input" placeholder="Ex. : près de la pharmacie" value={giftRecipientLandmark} onChange={(e) => setGiftRecipientLandmark(e.target.value)} />
                  </div>
                )}
                <label className="flex cursor-pointer items-center gap-2.5">
                  <input type="checkbox" className="h-4 w-4 rounded-[2px] border-ink/30 text-burgundy focus:ring-burgundy/30" checked={giftShowBuyerName} onChange={(e) => setGiftShowBuyerName(e.target.checked)} />
                  <span className="text-sm text-ink">Montrer mon nom</span>
                </label>
                <div>
                  <label className="co-label">Petit mot <span className="normal-case tracking-normal text-ink/40">(optionnel)</span></label>
                  <textarea className="co-input" rows={2} placeholder="Votre message…" value={giftMessage} onChange={(e) => setGiftMessage(e.target.value)} />
                </div>
              </div>
            )}
          </div>
  );

  const summaryTotals = isGp ? (
    <div className="space-y-2 text-sm">
      <div className="flex justify-between"><span className="text-ink/60">Produits</span><span className="font-medium text-ink">{formatFCFA(cartSubtotal + cartLotDiscount)}</span></div>
      {cartLotDiscount > 0 && <div className="flex justify-between gap-3 text-green-700"><span>Prix par quantité</span><span className="font-medium">-{formatFCFA(cartLotDiscount)}</span></div>}
      <div className="flex justify-between gap-3">
        <span className="text-ink/60">Expédition Retrait GP</span>
        <span className="text-right font-medium text-ink">{intl.quote ? formatFCFA(intl.quote.priceXof) : intl.quoteLoading ? <Loader2 size={14} className="inline animate-spin text-ink/40" aria-label="Calcul en cours" /> : intl.cityId ? 'Indisponible' : 'Choisissez une ville'}</span>
      </div>
      {promoDiscount > 0 && <div className="flex justify-between gap-3 text-green-700"><span>{promoLabel}</span><span className="font-medium">-{formatFCFA(promoDiscount)}</span></div>}
      {intlShippingOffered && intl.quote && <div className="flex justify-between gap-3 text-green-700"><span>Expédition offerte</span><span className="font-medium">-{formatFCFA(intl.quote.priceXof)}</span></div>}
      <div className="flex items-baseline justify-between rounded-lg bg-burgundy/[0.06] px-3 py-3">
        <span className="text-sm font-semibold text-ink">Total</span>
        <span className="text-lg font-bold leading-none text-burgundy">{intl.quote ? formatFCFA(intlTotal) : '—'}</span>
      </div>
    </div>
  ) : (
    <div className="space-y-2 text-sm">
      <div className="flex justify-between"><span className="text-ink/60">Produits</span><span className="font-medium text-ink">{formatFCFA(cartSubtotal + cartLotDiscount)}</span></div>
      {cartLotDiscount > 0 && <div className="flex justify-between gap-3 text-green-700"><span>Prix par quantité</span><span className="font-medium">-{formatFCFA(cartLotDiscount)}</span></div>}
      <div>
        <div className="flex justify-between gap-3">
          <span className="text-ink/60">Livraison Ezial</span>
          <span className={`text-right font-medium ${deliveryBlocked ? 'text-ink/60' : 'text-ink'}`}>
            {deliveryQuoteLoading && <Loader2 size={13} className="mr-1 inline animate-spin text-ink/40" aria-hidden="true" />}
            {deliveryFeeText}
          </span>
        </div>
        {deliveryToConfirmReason && <p className="mt-1 text-[11px] leading-relaxed text-ink/50">{deliveryToConfirmReason}</p>}
      </div>
      {urgentActive && <div className="flex justify-between"><span className="text-ink/60">Livraison urgente</span><span className="font-medium text-ink">{formatFCFA(estimatedUrgentFee)}</span></div>}
      {deliveryDiscount > 0 && <div className="flex justify-between gap-3 text-green-700"><span>Livraison offerte{appliedPromo?.code ? ` (code ${appliedPromo.code})` : ''}</span><span className="font-medium">-{formatFCFA(deliveryDiscount)}</span></div>}
      {promoDiscount > 0 && <div className="flex justify-between gap-3 text-green-700"><span>{promoLabel}</span><span className="font-medium">-{formatFCFA(promoDiscount)}</span></div>}
      <div className="flex items-baseline justify-between rounded-lg bg-burgundy/[0.06] px-3 py-3">
        <span className="text-sm font-semibold text-ink">Total estimé</span>
        <span className="text-right text-lg font-bold leading-none text-burgundy">{formatFCFA(estimatedTotal)}{deliveryBlocked && <span className="mt-1 block text-xs font-medium text-ink/55">+ livraison à confirmer</span>}</span>
      </div>
      {isGift && (
        <div className="flex items-start gap-1.5 border-t border-ink/10 pt-3 text-xs text-ink/60">
          <Gift size={13} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
          <span>Cadeau pour {giftRecipientName || 'le destinataire'}{isGp ? '.' : ', livré à son adresse.'}</span>
        </div>
      )}
    </div>
  );

  return (
    <div className="container-pro max-w-5xl py-5 sm:py-8">
      <AttentionNotice notice={notice} onClose={hideNotice} />
      <PromotionPreviewSync previewKey={previewKey} onResult={handlePreviewResult} />
      <button
        type="button"
        onClick={() => (step === 0 ? navigate('/panier') : setStep(step - 1))}
        disabled={processing}
        className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-ink/60 transition-colors hover:text-ink disabled:opacity-50"
      >
        <ArrowLeft size={16} aria-hidden="true" /> {step === 0 ? 'Retour au panier' : 'Retour'}
      </button>
      <OrderToPay />
      <h1 className="mb-6 font-display text-[30px] font-medium leading-tight text-ink lg:text-4xl">Finaliser ma commande</h1>
      {orderingClosed && (
        <div role="status" className="mb-6 flex items-start gap-2.5 rounded-lg border border-burgundy/20 bg-burgundy/[0.04] p-4 text-sm text-ink/80">
          <Clock size={18} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" />
          <div>
            <p className="font-semibold text-burgundy">{ORDERING_CLOSED_TITLE}</p>
            <p className="mt-1 leading-relaxed">{ORDERING_CLOSED_TEXT}</p>
          </div>
        </div>
      )}
      <div className="mx-auto mb-6 max-w-sm sm:mb-8 lg:mx-0 lg:max-w-md"><CheckoutSteps steps={steps} current={step} /></div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-14">
        <div className="mx-auto w-full max-w-xl lg:mx-0 lg:max-w-none">
          {/* Step 0: Customer info */}
          {step === 0 && (
            <div className="space-y-5 fade-in">
              <h2 className="font-display text-[26px] font-medium leading-tight text-ink">Vos coordonnées</h2>
              {!customerUser && (
                <p className="!mt-2 text-sm text-ink/65">Pas besoin de compte. <button type="button" onClick={() => setShowLogin(true)} className="font-medium text-burgundy underline underline-offset-2">J’ai déjà un compte</button></p>
              )}
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <div data-field="firstName">
                  <label className="co-label">Prénom</label>
                  <input className={`co-input ${errors.firstName ? 'to-fix-input' : ''}`} aria-invalid={Boolean(errors.firstName)} value={form.firstName} onChange={(e) => { setForm({ ...form, firstName: e.target.value }); clearError('firstName'); }} />
                  {errors.firstName && <p className="to-fix-text mt-1">{errors.firstName}</p>}
                </div>
                <div data-field="lastName">
                  <label className="co-label">Nom</label>
                  <input className={`co-input ${errors.lastName ? 'to-fix-input' : ''}`} aria-invalid={Boolean(errors.lastName)} value={form.lastName} onChange={(e) => { setForm({ ...form, lastName: e.target.value }); clearError('lastName'); }} />
                  {errors.lastName && <p className="to-fix-text mt-1">{errors.lastName}</p>}
                </div>
              </div>
              <div data-field="phone">
                <label className="co-label">Téléphone</label>
                <div className={`co-phone ${errors.phone ? 'to-fix-input' : ''}`}><PhoneField className="co-input" value={form.phone} onChange={(v) => { setForm({ ...form, phone: v }); clearError('phone'); }} /></div>
                {errors.phone && <p className="to-fix-text mt-1">{errors.phone}</p>}
              </div>
              <div data-field="email">
                <label className="co-label">Email <span className="normal-case tracking-normal text-ink/40">(optionnel)</span></label>
                <input type="email" className={`co-input ${errors.email ? 'to-fix-input' : ''}`} placeholder="vous@exemple.com" value={form.email} onChange={(e) => { setForm({ ...form, email: e.target.value }); clearError('email'); }} />
                {errors.email ? <p className="to-fix-text mt-1">{errors.email}</p> : (!customerUser || customerUser.isGuest) && <p className="mt-1 text-xs text-ink/50">Pour recevoir la facture et le lien de suivi.</p>}
              </div>

              {guestError && (
                <p role="alert" className="flex items-start gap-1.5 text-sm text-burgundy"><AlertCircle size={15} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {guestError}</p>
              )}
              <button onClick={() => void continueFromContact()} disabled={openingGuest} className="btn-shop w-full">{openingGuest ? <Loader2 size={17} className="animate-spin" aria-label="Un instant" /> : 'Continuer'}</button>
            </div>
          )}

          {/* Step 1: Delivery — fulfillment choice, address/map, gift details */}
          {step === 1 && (
            <div className="space-y-6 fade-in">
              <h2 className="font-display text-[28px] font-medium leading-tight text-ink">Comment recevoir votre commande ?</h2>

              <ReceptionChoice
                value={isGp ? 'gp' : allPickup ? 'pickup' : 'delivery'}
                delivery={reception.delivery}
                pickup={reception.pickup}
                pickupDetail={shopsInCart.length > 1 ? `Chez les ${shopsInCart.length} boutiques` : shopsInCart[0]?.address}
                gp={Boolean(intl.offer)}
                onChange={(choice) => {
                  setIntlShowErrors(false);
                  if (intl.offer) intl.setMode(choice === 'gp' ? 'gp' : 'dakar');
                  if (choice !== 'gp') setShopFulfillments(Object.fromEntries(shopsInCart.map((s) => [s.id, choice])));
                }}
              />

              {isGp && (
                <IntlPickupSelector intl={intl} lines={intlLines} total={intlTotal} shippingOffered={intlShippingOffered} showErrors={intlShowErrors} onGoToCart={() => navigate('/panier')} onRemoveLine={removeFromCart} />
              )}

              {!isGp && (<>
              {/* Plusieurs boutiques : une ligne pour chacune de celles qui acceptent le retrait. */}
              {reception.perShop.length > 0 && (
                <div className="divide-y divide-ink/10 rounded-lg border border-ink/15 px-4">
                  {shopsInCart.filter((s) => reception.perShop.includes(s.id)).map((s) => (
                    <ShopReceptionRow key={s.id} name={s.name} delivery={s.deliverable} address={s.address} value={getShopFulfillment(s.id)} onChange={(v) => setShopFulfillments({ ...shopFulfillments, [s.id]: v })} />
                  ))}
                </div>
              )}

              {/* Quartier : jamais choisi d'office (demande de la personne, 1er janv. 2027), demandé seulement pour une livraison. */}
              {hasDeliveryShops && (
                <div data-field="quartier">
                  <label className="co-label" htmlFor="quartier-livraison">Votre quartier</label>
                  <div className="relative">
                    <select id="quartier-livraison" className={`co-input appearance-none pr-10 ${errors.quartier ? 'to-fix-input' : ''}`} aria-invalid={Boolean(errors.quartier)} value={form.quartier} onChange={(e) => { setForm({ ...form, quartier: e.target.value }); clearError('quartier'); }}>
                      <option value="" disabled>Choisissez votre quartier</option>
                      {Object.keys(quartierToZone).map((q) => <option key={q} value={q}>{q}</option>)}
                    </select>
                    <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/45" aria-hidden="true" />
                  </div>
                  {errors.quartier && <p className="to-fix-text mt-1">{errors.quartier}</p>}
                </div>
              )}

              {/* Position de livraison — requise dès qu'une boutique livre */}
              {hasDeliveryShops && (
                <div data-field="location" className={`space-y-3 rounded-lg p-4 ${errors.location && !location ? 'bg-red-50 ring-2 ring-red-600' : 'border border-ink/15'}`}>
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><MapPin size={16} className="text-burgundy" /> Où livrer ?</h3>
                  {errors.location && !location && (
                    <p role="alert" className="to-fix-text"><AlertCircle size={16} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {missingLocationMessage(locationStatus)}</p>
                  )}
                  {!location && !errors.location && (
                    <p className="flex items-center gap-1.5 text-sm font-medium text-amber-700"><AlertTriangle size={15} /> Position non définie</p>
                  )}

                  {/* Adresses déjà utilisées : un toucher suffit ; les boutons dessous permettent d'en changer. */}
                  {!isGift && recentPlaces.length > 0 && (
                    <div className="space-y-2">
                      {recentPlaces.map((place, index) => (
                        <button key={`${place.lat},${place.lng}`} type="button" onClick={() => applySavedPlace(index)} className={`opt-row items-center ${locationMode === 'saved' && selectedPlace === index ? 'opt-row-active' : ''}`}>
                          <MapPin size={16} className={`flex-shrink-0 ${locationMode === 'saved' && selectedPlace === index ? 'text-burgundy' : 'text-ink/40'}`} />
                          <span className="min-w-0 text-left">
                            <span className="block truncate text-sm font-medium text-ink">{placeTitle(place)}</span>
                            {place.label && place.landmark && <span className="block truncate text-xs text-ink/50">{place.landmark}</span>}
                          </span>
                          <Radio active={locationMode === 'saved' && selectedPlace === index} />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Mode toggle */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {/* One tap both selects GPS mode and asks for the position —
                        no second "Utiliser ma position actuelle" button below. */}
                    <button
                      type="button"
                      onClick={() => { setSelectedPlace(-1); setSelectedLabel(null); setLocationMode('gps'); requestLocation(); }}
                      disabled={locationStatus === 'requesting'}
                      className={`${locationMode === 'gps' ? 'btn-shop' : 'btn-shop-line'} !px-3 !py-3 !text-[11px]`}
                    >
                      {locationStatus === 'requesting'
                        ? <><Loader2 size={14} className="animate-spin" /> Détection…</>
                        : <><Navigation size={14} /> Ma position</>}
                    </button>
                    <button type="button" onClick={openManualLocationMode} className={`${locationMode === 'manual' ? 'btn-shop' : 'btn-shop-line'} !px-3 !py-3 !text-[11px]`}>
                      <Search size={14} /> Chercher une adresse
                    </button>
                  </div>

                  {locationMode === 'gps' && (location || !errors.location) && (locationStatus === 'granted' || locationStatus === 'denied' || locationStatus === 'unsupported') && (
                    <div className="space-y-2 rounded-lg border border-ink/15 p-3.5">
                      {locationStatus === 'granted' && (
                        <button type="button" onClick={requestLocation} className="flex items-center gap-1.5 text-xs font-medium text-burgundy hover:underline">
                          <MapPin size={13} /> Actualiser
                        </button>
                      )}
                      {locationStatus === 'denied' && (
                        <p className="flex items-start gap-1.5 text-xs text-burgundy"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> Position refusée : cherchez votre adresse.</p>
                      )}
                      {locationStatus === 'unsupported' && (
                        <p className="flex items-start gap-1.5 text-xs text-burgundy"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> Position indisponible : cherchez votre adresse.</p>
                      )}
                    </div>
                  )}

                  {locationMode === 'manual' && (
                    <div className="space-y-3 rounded-lg border border-ink/15 p-3.5">
                      <div>
                        <label className="co-label">Adresse ou lieu</label>
                        <div className="relative">
                          <input
                            type="text"
                            className="co-input min-w-0 w-full pr-10"
                            placeholder="Ex. : Sacré-Cœur 3, Dakar"
                            value={addressSearch.query}
                            onChange={(e) => addressSearch.setQuery(e.target.value)}
                          />
                          <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/30">
                            {addressSearch.searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                          </span>
                        </div>
                      </div>

                      {addressSearch.error && <p className="flex items-start gap-1.5 text-xs text-burgundy"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" /> {addressSearch.error}</p>}

                      {addressSearch.results && addressSearch.results.length > 0 && (
                        <div className="space-y-2">
                          {addressSearch.notice && <p className="text-xs text-ink/50">{addressSearch.notice}</p>}
                          <div className="divide-y divide-ink/10 overflow-hidden rounded-lg border border-ink/15">
                            {addressSearch.results.map((r) => (
                              <button key={r.id} type="button" onClick={() => applySearchResult(r)} className="block w-full px-3 py-2.5 text-left text-sm text-ink/75 hover:bg-cream/60">
                                {r.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {(selectedLabel || manualAdjusted || resolvingAddress) && (
                        <div className="flex items-start gap-2 rounded-lg border border-green-300 bg-green-50 p-3">
                          <Check size={16} className="mt-0.5 flex-shrink-0 text-green-600" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-green-800">Adresse choisie</p>
                            {resolvingAddress ? (
                              <p className="mt-0.5 text-xs text-ink/50">Recherche…</p>
                            ) : selectedLabel ? (
                              <p className="mt-0.5 flex items-start gap-1.5 text-sm text-ink/75"><MapPin size={14} className="mt-0.5 flex-shrink-0 text-burgundy" /> {selectedLabel}</p>
                            ) : manualAdjusted ? (
                              <p className="mt-0.5 text-xs text-ink/60">Position choisie sur la carte.</p>
                            ) : null}
                          </div>
                        </div>
                      )}

                      <GoogleLocationPickerMap position={location} onChange={handleMapPick} />
                    </div>
                  )}
                </div>
              )}

              {hasDeliveryShops && (
                <div className="space-y-4">
                  <div>
                    <label className="co-label">Point de repère <span className="normal-case tracking-normal text-ink/40">(optionnel)</span></label>
                    <input className="co-input" placeholder="Ex. : près de la pharmacie" value={form.landmark} onChange={(e) => setForm({ ...form, landmark: e.target.value })} />
                  </div>
                  <div>
                    <label className="co-label">Instructions <span className="normal-case tracking-normal text-ink/40">(optionnel)</span></label>
                    <textarea className="co-input" rows={2} placeholder="Ex. : portail noir" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
                  </div>
                </div>
              )}

              {/* Delivery preference (only if at least one delivery) */}
              {hasDeliveryShops && (
                <div className="space-y-3 border-t border-ink/10 pt-5">
                  <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Clock size={17} className="text-burgundy" aria-hidden="true" /> Quand livrer ?</h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button onClick={() => { setUrgent(false); setPreference({ type: 'none' }); }} className={`opt-row items-center ${preference.type === 'none' ? 'opt-row-active' : ''}`}>
                      <Clock size={16} className={preference.type === 'none' ? 'text-burgundy' : 'text-ink/40'} />
                      <span className="text-sm font-medium text-ink">Dès que possible</span>
                      <Radio active={preference.type === 'none'} />
                    </button>
                    <button onClick={() => { setUrgent(false); setPreference({ type: 'preferred', date: normalDeliveryDays(undefined, undefined, slow.readyDays)[0], window: deliveryWindows[0] }); }} className={`opt-row items-center ${preference.type === 'preferred' && !urgentActive ? 'opt-row-active' : ''}`}>
                      <Clock size={16} className={preference.type === 'preferred' && !urgentActive ? 'text-burgundy' : 'text-ink/40'} />
                      <span className="text-left">
                        <span className="block text-sm font-medium text-ink">Créneau souhaité</span>
                        <span className="block text-xs text-ink/55">Selon nos disponibilités, sans garantie</span>
                      </span>
                      <Radio active={preference.type === 'preferred' && !urgentActive} />
                    </button>
                    {urgentOffer && (
                      <button onClick={chooseUrgent} className={`opt-row items-center sm:col-span-2 ${urgentActive ? 'opt-row-active' : ''}`}>
                        <Zap size={16} className={urgentActive ? 'text-burgundy' : 'text-ink/40'} />
                        <span className="text-left">
                          <span className="block text-sm font-medium text-ink">Livraison urgente <span className="font-normal text-ink/55">(+{formatFCFA(urgentOffer.fee)})</span></span>
                          <span className="block text-xs text-ink/55">Prioritaire, au créneau choisi</span>
                        </span>
                        <Radio active={urgentActive} />
                      </button>
                    )}
                  </div>
                  {slowNote && urgentOptions && (
                    <p className="rounded-xl bg-burgundy/5 px-4 py-3 text-sm text-ink/80"><span className="font-semibold text-burgundy">Livraison urgente impossible pour cette commande.</span> {slowNote}</p>
                  )}
                  {urgentActive && urgentOffer && (
                    <div data-field="urgent" className="fade-in space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="co-label">Jour</label>
                          <div className="relative">
                            <select
                              className="co-input appearance-none pr-10"
                              value={preference.date}
                              onChange={(e) => {
                                const day = urgentOffer.days.find((d) => d.date === e.target.value);
                                if (day) setPreference({ type: 'preferred', date: day.date, window: day.slots[0].label });
                              }}
                            >
                              {urgentOffer.days.map((d) => <option key={d.date} value={d.date}>{urgentDayLabel(d.date)}</option>)}
                            </select>
                            <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/45" aria-hidden="true" />
                          </div>
                        </div>
                        <div>
                          <label className="co-label">Créneau</label>
                          <div className="relative">
                            <select className="co-input appearance-none pr-10" value={preference.window} onChange={(e) => setPreference({ ...preference, window: e.target.value })}>
                              {(urgentDay?.slots ?? []).map((s) => <option key={s.label} value={s.label}>{s.label}</option>)}
                            </select>
                            <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/45" aria-hidden="true" />
                          </div>
                        </div>
                      </div>
                      {errors.urgent && <p className="to-fix-text">{errors.urgent}</p>}
                    </div>
                  )}
                  {preference.type === 'preferred' && !urgentActive && (
                    <div data-field="day" className="fade-in space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="co-label">Jour</label>
                          {/* Liste et non calendrier : sur iPhone, le calendrier laissait choisir aujourd'hui ou un jour passé. */}
                          <div className="relative">
                            <select className="co-input appearance-none pr-10" value={preference.date} onChange={(e) => { setPreference({ ...preference, date: e.target.value }); setErrors((prev) => { const next = { ...prev }; delete next.day; return next; }); }}>
                              {normalDeliveryDays(undefined, undefined, slow.readyDays).map((d) => <option key={d} value={d}>{normalDayLabel(d)}</option>)}
                            </select>
                            <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/45" aria-hidden="true" />
                          </div>
                        </div>
                        <div>
                          <label className="co-label">Créneau</label>
                          <div className="relative">
                            <select className="co-input appearance-none pr-10" value={preference.window} onChange={(e) => setPreference({ ...preference, window: e.target.value })}>
                              {deliveryWindows.map((w) => <option key={w} value={w}>{w}</option>)}
                            </select>
                            <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/45" aria-hidden="true" />
                          </div>
                        </div>
                      </div>
                      {errors.day && <p className="to-fix-text">{errors.day}</p>}
                      {/* L'heure gratuite reste (les clientes travaillent) mais doit se lire comme un souhait (30 déc. 2026). */}
                      <p className="rounded-xl bg-cream px-4 py-3 text-sm text-ink/75">
                        <span className="font-semibold text-ink">C’est un souhait, pas une heure garantie.</span> Le livreur vous appelle avant de passer.
                        {urgentOffer && <> Pour être prioritaire à l’heure choisie : livraison urgente (+{formatFCFA(urgentOffer.fee)}).</>}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Cadeau : en dernier, c'est l'exception. */}
              <div className="border-t border-ink/10 pt-5">{giftSection}</div>

              {/* Frais de livraison : une ligne discrète, juste avant de continuer. */}
              {hasDeliveryShops && (
                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink/55">
                  <Truck size={13} className="text-ink/40" aria-hidden="true" />
                  Livraison Ezial : {deliveryFeeText} ·
                  <button type="button" onClick={() => setInfoSheet('livraison')} className="underline underline-offset-2">Délais et frais</button>
                </p>
              )}
              {hasDeliveryShops && deliveryToConfirmReason && location && (
                <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink/55">
                  {deliveryToConfirmReason}
                  <button type="button" onClick={retryDeliveryQuote} className="font-medium text-burgundy underline underline-offset-2">Recalculer</button>
                </p>
              )}
              </>)}

              {isGp && giftSection}

              {isGp && intlShowErrors && intlBlock && (
                <p role="alert" className="flex items-start gap-1.5 text-xs text-burgundy"><AlertCircle size={13} className="mt-0.5 flex-shrink-0" aria-hidden="true" /> {intlBlock}</p>
              )}

              <div className="grid grid-cols-[auto_1fr] gap-3 pt-1">
                <button onClick={() => setStep(0)} className="btn-shop-line">Retour</button>
                {isGp ? (
                  <button onClick={() => { setIntlShowErrors(true); if (intlBlock) { showNotice(intlBlock); return; } trackShippingStep(); setStep(2); }} disabled={intl.quoteLoading || intl.ineligibleIds.length > 0} className="btn-shop">Continuer</button>
                ) : (
                  <button onClick={() => { if (validateDeliveryInfo()) { trackShippingStep(); setStep(2); } }} className="btn-shop">Continuer</button>
                )}
              </div>
            </div>
          )}

          {/* Step 2: Payment + Summary */}
          {step === 2 && (
            <div className="space-y-6 fade-in">
              <h2 className="font-display text-[28px] font-medium leading-tight text-ink">Paiement</h2>

              {/* Récapitulatif complet sur mobile ; sur ordinateur il se trouve
                  dans la colonne de droite. */}
              <div className="space-y-4 rounded-lg border border-ink/15 p-4 lg:hidden">
                <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><FileText size={17} className="text-burgundy" aria-hidden="true" /> Récapitulatif</h3>
                <div className="space-y-4">{summaryLines}{cartGifts(cart, catalogProducts).map((g) => <GiftNote key={g.id} gift={g} />)}</div>
                <div className="border-t border-ink/10 pt-4">{summaryTotals}</div>
              </div>

              {/* Promo code — the discount shown is always confirmed by
                  validate_promo_code() server-side; create_order() itself
                  re-validates and recomputes it again authoritatively. */}
              <div className="space-y-2">
                <label className="co-label">Code promo</label>
                {promoCode && appliedPromo ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-green-300 bg-green-50 px-3 py-2.5">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-green-700"><Check size={15} /> {promoCode} : -{formatFCFA(appliedPromo.productDiscount + deliveryDiscount)}</span>
                    <button onClick={handleRemovePromo} className="flex-shrink-0 text-xs font-medium text-ink/55 hover:text-burgundy">Retirer</button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input className="co-input flex-1 uppercase" placeholder="Ex : EZIAL10" value={promoInput} onChange={(e) => { setPromoInput(e.target.value); setPromoError(''); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void handleApplyPromo(); } }} />
                    <button onClick={() => void handleApplyPromo()} disabled={promoChecking || !promoInput.trim()} className="btn-shop-line flex-shrink-0 !px-5">
                      {promoChecking ? <Loader2 size={15} className="animate-spin" /> : 'Appliquer'}
                    </button>
                  </div>
                )}
                {promoError && <p className="text-xs text-burgundy">{promoError}</p>}
                {promoCode && appliedPromo && promoPercentNote && <p className="text-xs text-ink/60">{promoPercentNote}</p>}
                {!promoCode && appliedPromo?.automatic && (appliedPromo.productDiscount > 0 || appliedPromo.deliveryDiscount > 0) && (
                  <p className="text-xs text-green-700">Offre : {appliedPromo.name}{appliedPromo.productDiscount > 0 ? ` (−${formatFCFA(appliedPromo.productDiscount)})` : ''}</p>
                )}
              </div>

              {isGp && <IntlOrderRecap intl={intl} total={intlTotal} shippingOffered={intlShippingOffered} detailed />}

              <div ref={paymentSectionRef} className={`space-y-3 ${paymentMissing && !payment ? 'to-fix' : ''}`}>
                <h3 id="payer-avec" className="flex items-center gap-2 text-[15px] font-semibold text-ink"><Wallet size={17} className="text-burgundy" aria-hidden="true" /> Payer avec</h3>
                {paymentMissing && !payment && (
                  <p role="alert" className="flex items-center gap-1.5 text-sm font-medium text-red-700"><AlertCircle size={15} className="flex-shrink-0" aria-hidden="true" /> Choisissez votre moyen de paiement.</p>
                )}
                {openMethods?.waveUnavailable && (
                  <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">Wave est momentanément indisponible. Vous pouvez payer avec Orange Money, ou réessayer Wave dans quelques minutes.</p>
                )}
                <div role="radiogroup" aria-labelledby="payer-avec" className="space-y-2">
                  {(cardAvailable ? [...shownMethods, cardOption] : shownMethods).map((p) => {
                    const Icon = p.icon;
                    return (
                      <button key={p.id} type="button" role="radio" aria-checked={payment === p.id} onClick={() => { setChosenPayment(p.id); hideNotice(); }} className={`opt-row items-center !p-4 ${payment === p.id ? 'opt-row-active' : ''}`}>
                        {p.id === 'card' ? (
                          <span className="flex flex-shrink-0 items-center gap-1" aria-label="Visa, Mastercard">
                            <img src="/paiement/visa.png" alt="Visa" width={31} height={12} className="h-3 w-auto" />
                            <img src="/paiement/mastercard.png" alt="Mastercard" width={28} height={18} className="h-[18px] w-auto" />
                          </span>
                        ) : PAYMENT_LOGOS[p.id]
                          ? <img src={PAYMENT_LOGOS[p.id]} alt="" width={28} height={28} className="h-7 w-7 flex-shrink-0 rounded-md object-cover" />
                          : <Icon size={19} className={`flex-shrink-0 ${payment === p.id ? 'text-burgundy' : 'text-ink/40'}`} />}
                        <p className="text-sm font-medium text-ink">{p.label}</p>
                        <Radio active={payment === p.id} />
                      </button>
                    );
                  })}
                  {/* Carte bancaire pas encore ouverte au public : ligne grisée avec étiquette, non sélectionnable. */}
                  {cardChecked && !cardAvailable && (
                    <div className="opt-row items-center !p-4 cursor-not-allowed opacity-60" aria-disabled="true" role="group" aria-label="Carte bancaire : en cours d’activation">
                      <span className="flex flex-shrink-0 items-center gap-1" aria-hidden="true">
                        <img src="/paiement/visa.png" alt="" width={31} height={12} className="h-3 w-auto" />
                        <img src="/paiement/mastercard.png" alt="" width={28} height={18} className="h-[18px] w-auto" />
                      </span>
                      <p className="text-sm font-medium text-ink">Carte bancaire</p>
                      <span className="ml-auto whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">En cours d’activation</span>
                    </div>
                  )}
                </div>
                {cardChecked && !cardAvailable && (
                  <p className="rounded-lg bg-cream/70 p-3 text-xs leading-relaxed text-ink/70" role="status">
                    Le paiement par carte bancaire (Visa, Mastercard) est en cours d’activation. En attendant, vous pouvez payer avec Orange Money
                    {openMethods?.wave ? ' ou Wave' : ''}, ou <button type="button" onClick={() => navigate('/info/contact')} className="font-medium text-burgundy underline underline-offset-2">contacter le service clientèle</button>.
                  </p>
                )}
              </div>


              {submitError && (
                <p className="flex items-start gap-1.5 rounded-lg border border-burgundy/20 bg-burgundy/[0.04] p-3 text-sm text-burgundy">
                  <AlertCircle size={15} className="mt-0.5 flex-shrink-0" /> {submitError}
                </p>
              )}

              {/* Barre de validation : reste visible en bas de l'écran sur mobile. */}
              <div className="sticky bottom-[var(--consent-bar-h,0px)] z-20 -mx-4 border-t border-ink/10 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:bottom-0 sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                <p className="mb-2.5 text-center text-xs leading-relaxed text-ink/55">
                  En payant, vous acceptez les{' '}
                  <button type="button" onClick={() => setInfoSheet('conditions-generales')} className="font-medium text-burgundy underline underline-offset-2">conditions générales de vente</button>.
                </p>
                {isGp && intlBlock && (
                  <p role="alert" className="mb-2.5 flex items-start justify-center gap-1.5 text-center text-xs font-medium text-red-700">
                    <AlertTriangle size={14} className="mt-px flex-shrink-0" aria-hidden="true" />
                    {intlBlock}
                  </p>
                )}
                {deliveryBlocked && !deliveryQuoteLoading && (
                  <div role="alert" className="mb-2.5 flex flex-col items-center gap-1.5 text-center text-xs font-medium text-red-700">
                    <p className="flex items-start justify-center gap-1.5">
                      <AlertTriangle size={14} className="mt-px flex-shrink-0" aria-hidden="true" />
                      Vérifiez votre adresse de livraison.
                    </p>
                    {location && <button type="button" onClick={retryDeliveryQuote} className="text-burgundy underline underline-offset-2">Recalculer</button>}
                  </div>
                )}
                {hasStockIssue && (
                  <p role="alert" className="mb-2.5 flex items-start justify-center gap-1.5 text-center text-xs font-medium text-red-700">
                    <AlertTriangle size={14} className="mt-px flex-shrink-0" aria-hidden="true" />
                    Stock insuffisant pour un article du panier.
                  </p>
                )}
                <div className="grid grid-cols-[auto_1fr] gap-3">
                  <button onClick={() => setStep(1)} className="btn-shop-line" disabled={processing}>Retour</button>
                  <button onClick={placeOrder} className="btn-shop" disabled={processing || hasStockIssue || orderingClosed || (isGp && !!intlBlock) || deliveryBlocked}>
                    {processing ? <><Loader2 size={17} className="animate-spin" /> Traitement…</> : <><Lock size={16} aria-hidden="true" /> {isGp ? `Payer ${formatFCFA(intlTotal)}` : deliveryBlocked ? (deliveryQuoteLoading ? 'Calcul de la livraison…' : 'Livraison à confirmer') : `Payer ${formatFCFA(estimatedTotal)} (estimé)`}</>}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Récapitulatif — colonne de droite sur ordinateur */}
        <aside className="hidden lg:block lg:sticky lg:top-[90px] lg:self-start">
          <div className="space-y-5 rounded-lg border border-ink/15 bg-cream/40 p-6">
            <h3 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><FileText size={17} className="text-burgundy" aria-hidden="true" /> Récapitulatif</h3>
            <div className="max-h-72 space-y-4 overflow-y-auto pr-1">{summaryLines}{cartGifts(cart, catalogProducts).map((g) => <GiftNote key={g.id} gift={g} />)}</div>
            <div className="border-t border-ink/10 pt-5">{summaryTotals}</div>
          </div>
        </aside>
      </div>
      {infoSheet && (
        <Suspense fallback={null}>
          <InfoSheet slug={infoSheet} onClose={() => setInfoSheet(null)} />
        </Suspense>
      )}
    </div>
  );
}

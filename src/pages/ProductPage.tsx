import { FINAL_SALE_TITLE, isFinalSale, isUnopenedOnly } from '@/shared/returnRules';
import GiftNote from '@/components/GiftNote';
import { giftOf, readyText } from '@/lib/productServiceCore';
import { isSoldOut, soldOutLast } from '@/lib/stockBadge';
import { trackCommerce } from '@/lib/tracking';
import { productToTrackItem } from '@/lib/trackingItems';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import AddedToCartSheet from '@/components/AddedToCartSheet';
import AttentionNotice from '@/components/AttentionNotice';
import { goToProblem, useAttentionNotice } from '@/lib/useAttentionNotice';
import { missingOptionsMessage } from '@/lib/missingInfoCore';
import { useBackToClose } from '@/lib/useBackToClose';
import { shopPath } from '@/lib/shopUrl';
import { recordProductView } from '@/lib/browsingHistory';
import { recordProductInteraction } from '@/lib/productInteractions';
import { useProductPendingDate } from '@/lib/supabaseProductAvailability';
import AvailabilityNotice from '@/components/AvailabilityNotice';
import { useApp } from '@/store/AppContext';
import { getProduct, getVariantPrice, getProductsFromSameShop, getSimilarProducts, isRealCatalogId } from '@/data/products';
import { getShop, registerSupabaseShops } from '@/data/shops';
import { fetchProductDetailFromSupabase, fetchPublicProductSupplier } from '@/lib/supabaseCatalog';
import { useNoIndex } from '@/lib/seoHead';
import { isProductUuid, productPath } from '@/lib/productUrl';
import { fetchProductReviews, submitReview, deleteReview, createReviewReport, type Review, type ReviewReportReason } from '@/lib/supabaseReviews';
import ReviewReportModal from '@/components/ReviewReportModal';
import {
  categoryMap, fabricQuantityRules, fabricSaleModeUnit, fabricAvailabilityLabels,
  formatFabricQuantity, parseFabricQuantity, validateFabricQuantity, type FabricSaleMode,
} from '@/data/categories';
import { formatFCFA } from '@/data/products';
import ProductGallery from '@/components/ProductGallery';
import VariantSelector from '@/components/VariantSelector';
import PriceDisplay from '@/components/PriceDisplay';
import Rating from '@/components/Rating';
import FavoriteButton from '@/components/FavoriteButton';
import ProductGrid from '@/components/ProductGrid';
import ProductCarousel from '@/components/ProductCarousel';
import SmartImage from '@/components/SmartImage';
import MobileBuyBar from '@/components/MobileBuyBar';
import { isBayaProduct, parseWaistCm, waistError, WAIST_LABEL, WAIST_HINT } from '@/lib/waistMeasure';
import { CopyReference, ShareProduct } from '@/components/ProductShareActions';
import { DELIVERY } from '@/shared/siteInfo';
import FreeDeliveryNote from '@/components/FreeDeliveryNote';
import QuantityPriceNote from '@/components/QuantityPriceNote';
import LotOfferNote from '@/components/LotOfferNote';
import { textParagraphs } from '@/shared/seoText';
import { availableStock } from '@/lib/cartStock';
import { cannotOrderFrom, isDeliverable } from '@/lib/receptionCore';
import { ChevronRight, Store, Plus, Minus, Check, Star, Camera, X, ShieldCheck, Loader2, Truck, ShoppingBag, OctagonX, Clock, Info } from 'lucide-react';
import { productPhoto, variantColor } from '@/lib/colorPhotoCore';

const tabs = ['Description', 'Avis'] as const;
type Tab = (typeof tabs)[number];

// "Vous aimerez aussi" preview cap on the product page itself — "Voir
// tout" (/produit/:id/similaires) shows the full, uncapped list.
const SIMILAR_PREVIEW_LIMIT = 9;

export default function ProductPage({ productId }: { productId: string }) {
  const { navigate, addToCart, catalogProducts, customerUser } = useApp();
  // The product is usually already in the catalogue the home page loaded (or
  // in its local copy): it is shown at once, and the detail read below only
  // refreshes it in the background. Only a direct link opened on a cold start
  // waits for the server.
  const catalogRef = useRef(catalogProducts);
  catalogRef.current = catalogProducts;
  const findInCatalog = (key: string) => catalogRef.current.find((p) => p.id === key || p.slug === key);
  const [initialHit] = useState(() => findInCatalog(productId));
  const [supabaseProduct, setSupabaseProduct] = useState<ReturnType<typeof getProduct>>(initialHit);
  const [supabaseShop, setSupabaseShop] = useState<ReturnType<typeof getShop>>(initialHit ? getShop(initialHit.shopId) : undefined);
  const [loading, setLoading] = useState(!(initialHit && getShop(initialHit.shopId)));
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoadError('');
    const hit = findInCatalog(productId);
    const hitShop = hit ? getShop(hit.shopId) : undefined;
    if (hit && hitShop) {
      setSupabaseProduct(hit);
      setSupabaseShop(hitShop);
      setLoading(false);
    } else {
      setLoading(true);
      setSupabaseProduct(undefined);
      setSupabaseShop(undefined);
    }
    fetchProductDetailFromSupabase(productId).then(({ product, shop, error }) => {
      if (cancelled) return;
      // A failed refresh never replaces a product that is already displayed.
      if (error) { if (!(hit && hitShop)) setLoadError(error); setLoading(false); return; }
      // Registered so getShop() (used elsewhere on this same page, and by
      // any other component reached afterward) can resolve this shop too —
      // without this, a shop only ever known via this direct product fetch
      // would stay invisible to getShop() for the rest of the session.
      if (shop) registerSupabaseShops([shop]);
      setSupabaseProduct(product ?? undefined);
      setSupabaseShop(shop ?? undefined);
      setLoading(false);
    });
    return () => { cancelled = true; };
    // findInCatalog reads the latest catalogue through a ref: it must not restart the read.
  }, [productId]);

  const product = supabaseProduct;

  // Fiche consultée : une fois par produit et par visite de la page.
  const viewedItemId = useRef<string | null>(null);
  useEffect(() => {
    if (!product?.id || viewedItemId.current === product.id) return;
    viewedItemId.current = product.id;
    trackCommerce({ type: 'view_item', item: productToTrackItem(product) });
  }, [product]);

  // Nom du fournisseur (Ezial Boutique uniquement) : lu par une fonction serveur
  // qui ne renvoie que le nom — voir fetchPublicProductSupplier.
  const [supplierName, setSupplierName] = useState<string | null>(null);
  useEffect(() => {
    setSupplierName(null);
    if (!product?.id || !isRealCatalogId(product.id)) return;
    let cancelled = false;
    fetchPublicProductSupplier(product.id).then((name) => { if (!cancelled) setSupplierName(name); });
    return () => { cancelled = true; };
  }, [product?.id]);


  // An old id-based link (/produit/<uuid>) shows the product's descriptive
  // URL in the address bar once it is known — same page, no new history
  // entry. Search engines get the real 301 from Cloudflare's _redirects.
  useEffect(() => {
    if (!product?.slug || !isProductUuid(productId)) return;
    window.history.replaceState(window.history.state, '', `${productPath(product)}${window.location.search}`);
  }, [product, productId]);
  const [variants, setVariants] = useState<Record<string, string>>({});
  const [qty, setQty] = useState(1);
  // Tissus only — the quantity field's raw text (so the customer can type
  // "4," mid-entry without it being reformatted out from under them) and
  // the validation message for whatever's currently in it. qty itself only
  // ever holds the last value that passed validateFabricQuantity.
  const [qtyText, setQtyText] = useState('1');
  const [qtyError, setQtyError] = useState('');
  const [tab, setTab] = useState<Tab>('Description');
  const [added, setAdded] = useState(false);
  // Panneau « Dans votre panier » : montre tout de suite la suite (Commander), sans quitter la fiche.
  const [sheet, setSheet] = useState<{ total: number; detail: string } | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const [error, setError] = useState('');
  // Options oubliées (taille, couleur…) : entourées en rouge et annoncées en haut de l'écran.
  const [missingOptions, setMissingOptions] = useState<string[]>([]);
  const { notice, show: showNotice, hide: hideNotice } = useAttentionNotice();
  // Baya : tour de taille du client (texte saisi + message). Une personnalisation
  // de la ligne, jamais une variante : le prix ne dépend pas de la mesure.
  const [waistText, setWaistText] = useState('');
  const [waistMsg, setWaistMsg] = useState('');
  const waistRef = useRef<HTMLInputElement>(null);
  useEffect(() => { setWaistText(''); setWaistMsg(''); setMissingOptions([]); hideNotice(); }, [productId, hideNotice]);

  // Real reviews (Supabase) — only ever fetched for a real catalog product
  // (mock demo products keep their static mock reviews, rendered further
  // below unchanged).
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewStats, setReviewStats] = useState<{ average: number; count: number }>({ average: 0, count: 0 });
  const [myRating, setMyRating] = useState(0);
  const [myComment, setMyComment] = useState('');
  const [myPhotos, setMyPhotos] = useState<File[]>([]);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [reviewSaved, setReviewSaved] = useState(false);
  const [enlargedReviewImage, setEnlargedReviewImage] = useState<string | null>(null);
  // Bouton « retour » d'Android : ferme la photo agrandie au lieu de quitter la fiche.
  useBackToClose(enlargedReviewImage !== null, () => setEnlargedReviewImage(null));
  const [reportingReviewId, setReportingReviewId] = useState<string | null>(null);
  // Only true while the customer deliberately opened "Modifier mon avis" —
  // the write form otherwise stays hidden once a review of theirs already
  // exists, so publishing doesn't leave the form sitting on top of it.
  const [isEditingReview, setIsEditingReview] = useState(false);

  const myExistingReview = reviews.find((r) => r.userId === customerUser?.id);

  const loadReviews = () => {
    if (!product || !isRealCatalogId(product.id)) return;
    fetchProductReviews(product.id).then(({ reviews: fetched, stats }) => {
      setReviews(fetched);
      setReviewStats(stats);
    });
  };

  const startEditReview = (rev: Review) => {
    setMyRating(rev.rating);
    setMyComment(rev.comment);
    setMyPhotos([]);
    setReviewError('');
    setIsEditingReview(true);
  };

  useEffect(() => {
    loadReviews();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id, customerUser?.id]);

  // A variant dimension with only one real option (e.g. a single available
  // color) is auto-selected — the customer is never forced to click it
  // before "Ajouter au panier"/"Acheter maintenant". A dimension with 2+
  // options still requires an explicit choice.
  useEffect(() => {
    if (!product) return;
    const autoSelected: Record<string, string> = {};
    for (const v of product.variants) {
      if (v.values.length === 1) autoSelected[v.name] = v.values[0];
    }
    setVariants(autoSelected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id]);

  // Remembered on this device only, for « Vous aimerez » (see browsingHistory).
  useEffect(() => {
    if (product?.id) recordProductView(product.id);
  }, [product?.id]);

  // Tendances : vue de fiche d'un client connecté (site public uniquement, voir
  // productInteractionsCore ; administrateurs et propriétaires ignorés par le serveur).
  useEffect(() => {
    if (product?.id && customerUser && isRealCatalogId(product.id)) recordProductInteraction(product.id, 'view');
  }, [product?.id, customerUser]);

  // Stock propre d'Ezial pas encore disponible : date (heure de Dakar), sinon null.
  const pendingDate = useProductPendingDate(product && isRealCatalogId(product.id) ? product.id : undefined);

  // Tissus: quantity starts at the sale mode's own minimum (0.5 m/kg, 1
  // pièce) instead of the generic "1" every other category starts from.
  useEffect(() => {
    if (product?.saleMode) {
      const min = fabricQuantityRules[product.saleMode].min;
      setQty(min);
      setQtyText(formatFabricQuantity(min));
      setQtyError('');
    } else {
      setQty(1);
    }
  }, [product?.id, product?.saleMode]);

  // Tissus only — the +/- buttons and the free-text field both end up here,
  // the buttons via an already-clamped, already-on-step value (so this
  // never actually rejects them), the field via whatever the customer typed.
  const applyFabricQty = (mode: FabricSaleMode, value: number) => {
    const err = validateFabricQuantity(mode, value);
    if (err) { setQtyError(err); return; }
    setQty(value);
    setQtyText(formatFabricQuantity(value));
    setQtyError('');
  };

  // Free typing in the field — never reformats what the customer is
  // actively typing (that would fight their cursor); only validates and,
  // once the text parses to a valid value, updates qty (used by the price
  // preview and "Ajouter au panier").
  const handleFabricQtyInput = (mode: FabricSaleMode, raw: string) => {
    setQtyText(raw);
    const parsed = parseFabricQuantity(raw);
    if (parsed === null) {
      setQtyError(raw.trim() === '' ? '' : 'Quantité invalide.');
      return;
    }
    const err = validateFabricQuantity(mode, parsed);
    if (err) { setQtyError(err); return; }
    setQty(parsed);
    setQtyError('');
  };

  // Le droit de publier un avis est vérifié par la base à l'enregistrement
  // (has_received_product) : aucune vérification préalable n'est nécessaire.
  const openTab = (t: Tab) => setTab(t);

  // Lien « Ajouter un commentaire » depuis une commande (?avis=1) : onglet Avis ouvert d'emblée.
  const wantsReviewTab = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('avis') === '1';
  const reviewTabScrolled = useRef(false);
  useEffect(() => {
    if (!wantsReviewTab || !product) return;
    if (tab !== 'Avis') openTab('Avis');
    if (!reviewTabScrolled.current) {
      reviewTabScrolled.current = true;
      window.setTimeout(() => document.getElementById('avis')?.scrollIntoView({ block: 'start' }), 300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsReviewTab, product?.id]);

  const handleSubmitReview = async () => {
    if (!product || !customerUser) return;
    if (myRating < 1) { setReviewError('Choisissez une note de 1 à 5 étoiles.'); return; }
    setReviewError('');
    setReviewSubmitting(true);
    const result = await submitReview(customerUser.id, { productId: product.id, rating: myRating, comment: myComment, photos: myPhotos });
    setReviewSubmitting(false);
    if (result.error) { setReviewError(result.error); return; }
    setMyPhotos([]);
    setIsEditingReview(false);
    setReviewSaved(true);
    setTimeout(() => setReviewSaved(false), 2000);
    loadReviews();
  };

  const handleReportReview = (reason: ReviewReportReason, details: string) => {
    if (!reportingReviewId) return Promise.resolve({ error: "Avis introuvable." });
    return createReviewReport(reportingReviewId, reason, details);
  };

  const handleDeleteReview = async (reviewId: string) => {
    await deleteReview(reviewId);
    setMyRating(0);
    setMyComment('');
    setIsEditingReview(false);
    loadReviews();
  };

  const dynamicPrice = useMemo(() => {
    if (!product) return { price: 0, oldPrice: undefined };
    return getVariantPrice(product, variants);
  }, [product, variants]);

  // Only once loading has really finished and the product is confirmed
  // missing — never while it loads, never on a network error.
  useNoIndex(!loading && !loadError && !product);

  if (loading) return <div className="container-pro py-20 text-center text-ink/50">Chargement du produit…</div>;
  if (loadError) return <div className="container-pro py-20 text-center text-ink/50">Une erreur est survenue lors du chargement du produit.</div>;
  if (!product) return (
    <div className="container-pro py-10">
      <div className="mb-10 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">Ce produit n’est plus en vente</h1>
        <p className="mt-1 text-sm text-ink/60">Voici d’autres articles qui pourraient vous plaire.</p>
        <button onClick={() => navigate('/')} className="btn-outline mt-4">Voir tous les produits</button>
      </div>
      <ProductGrid products={catalogProducts.filter((p) => !isSoldOut(p)).slice(0, 8)} columns={4} />
    </div>
  );

  const shop = supabaseShop ?? getShop(product.shopId);
  const cat = categoryMap[product.category];
  const gift = giftOf(product, catalogProducts);
  const outOfStock = product.stock === 0;
  const lowStock = product.stock > 0 && product.stock <= 3;
  const sameShopProducts = soldOutLast(getProductsFromSameShop(product, catalogProducts));
  const relatedIds = sameShopProducts.map((p) => p.id);
  const similarProducts = getSimilarProducts(product, catalogProducts, relatedIds, SIMILAR_PREVIEW_LIMIT);
  const requiredVariants = product.variants.map((v) => v.name);
  const allSelected = requiredVariants.every((name) => variants[name]);

  const handleVariant = (name: string, value: string) => { setVariants((prev) => ({ ...prev, [name]: value })); setMissingOptions((prev) => prev.filter((n) => n !== name)); setError(''); hideNotice(); };

  // Stock de la variante choisie (ou du produit sans variante) : une variante
  // épuisée ne peut pas être ajoutée au panier, même si d'autres restent en
  // stock. Simple garde-fou : create_order() revérifie le stock réel.
  const selectedStock = allSelected ? availableStock(product, variants, dynamicPrice.variantId) : null;
  const variantSoldOut = !outOfStock && selectedStock === 0;
  const soldOut = outOfStock || variantSoldOut;
  // Quantité maximale proposée (hors tissus, qui ont leurs propres bornes).
  const maxQty = !product.saleMode && selectedStock !== null && selectedStock > 0 ? selectedStock : null;
  // Une valeur d'option est épuisée quand toutes les variantes qui la portent
  // (compte tenu des autres options déjà choisies) ont un stock nul.
  const isValueSoldOut = (name: string, value: string): boolean => {
    const rows = (product.variantPrices ?? []).filter((vp) => vp.conditions[name] === value
      && Object.entries(variants).every(([k, v]) => k === name || vp.conditions[k] === undefined || vp.conditions[k] === v));
    return rows.length > 0 && rows.every((vp) => vp.stock === 0);
  };

  // Tissus only — blocks "Ajouter au panier"/"Acheter maintenant" while the
  // quantity field holds anything that isn't a currently-valid quantity
  // (empty, or failed validateFabricQuantity).
  const fabricQtyInvalid = Boolean(product.saleMode) && (qtyText.trim() === '' || qtyError !== '');

  const isBaya = isBayaProduct(product);

  const handleAdd = (buyNow = false) => {
    const refuse = (text: string) => { setError(text); showNotice(text); };
    const waistCm = isBaya ? parseWaistCm(waistText) ?? undefined : undefined;
    const waistMissing = isBaya && waistCm === undefined;
    if (waistMissing) setWaistMsg(waistError(waistText) ?? '');
    const missing = requiredVariants.filter((v) => !variants[v]);
    if (missing.length > 0) {
      setMissingOptions(missing);
      showNotice(missingOptionsMessage(missing, waistMissing) ?? '');
      goToProblem(`[data-option="${CSS.escape(missing[0])}"]`);
      return;
    }
    if (waistMissing) {
      showNotice(waistText.trim() ? waistError(waistText) ?? '' : missingOptionsMessage([], true) ?? '');
      waistRef.current?.focus({ preventScroll: true });
      waistRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    if (fabricQtyInvalid) {
      const text = qtyError || 'Indiquez la quantité pour continuer.';
      if (!qtyError) setQtyError(text);
      showNotice(text);
      goToProblem('[data-fabric-qty]', true);
      return;
    }
    if (soldOut) { refuse('Ce produit est épuisé dans cette option.'); return; }
    if (maxQty !== null && qty > maxQty) { setQty(maxQty); refuse(maxQty === 1 ? 'Un seul exemplaire disponible.' : `Plus que ${maxQty} exemplaires disponibles.`); return; }
    if (pendingDate) return;
    addToCart({ productId: product.id, shopId: product.shopId, quantity: qty, variants, unitPrice: dynamicPrice.price, variantId: dynamicPrice.variantId, ...(waistCm !== undefined ? { waistCm } : {}) });
    if (customerUser && isRealCatalogId(product.id)) recordProductInteraction(product.id, 'cart');
    if (buyNow) navigate('/checkout'); else { setAdded(true); setSheet({ total: dynamicPrice.price * qty, detail: Object.values(variants).filter(Boolean).join(' · ') }); setTimeout(() => setAdded(false), 2000); }
  };

  return (
    <div className="container-pro pb-8 pt-4 lg:py-8">
      <nav aria-label="Fil d'Ariane" className="mb-4 flex flex-wrap items-center gap-1.5 text-[11px] text-ink/45 lg:mb-6">
        <button onClick={() => navigate('/')} className="hover:text-burgundy">Accueil</button><ChevronRight size={11} aria-hidden="true" />
        {cat && <><button onClick={() => navigate(`/categorie/${cat.id}`)} className="hover:text-burgundy">{cat.label}</button><ChevronRight size={11} aria-hidden="true" /></>}
        <span className="line-clamp-1 text-ink/70">{product.name}</span>
      </nav>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,340px)_minmax(0,1fr)] md:gap-8 lg:grid-cols-[minmax(0,540px)_minmax(0,1fr)] lg:gap-16">
        <div className="relative mx-auto w-full sm:max-w-[480px] md:sticky md:top-[90px] md:mx-0 md:max-w-[340px] md:self-start lg:max-w-[540px]">
          <ProductGallery media={product.media ?? product.images.map((url) => ({ url, type: 'image' as const }))} alt={product.name} focusIndex={product.colorMediaIndex?.[variantColor(variants) ?? '']} />
          <div className="absolute right-3 top-3 z-10 flex flex-col gap-2">
            <FavoriteButton productId={product.id} className="!h-9 !w-9 !p-0" size={18} />
            <ShareProduct product={product} iconOnly />
          </div>
        </div>
        <div className="mx-auto w-full space-y-5 sm:max-w-[480px] md:mx-0 md:max-w-none">
          <div>
            <h1 className="font-display text-[28px] font-medium leading-tight text-ink sm:text-4xl">{product.name}</h1>
            {/* Boutique qui vend (y compris Ezial Boutique pour un produit de
               fournisseur) : le nom de la boutique ouvre sa page, sur tous les écrans. */}
            {shop && (
              <p className="mt-1.5 text-sm text-ink/55" data-testid="product-seller">
                Vendu par{' '}
                <button type="button" onClick={() => navigate(shopPath(shop))} className="font-medium text-ink/75 underline underline-offset-2 transition-colors hover:text-burgundy">{shop.name}</button>
              </p>
            )}
            {/* Fournisseur public : nom seul, distinct de la boutique qui vend. */}
            {supplierName && (
              <p className="mt-1 text-sm text-ink/55">Fournisseur : <span className="font-medium text-ink/75">{supplierName}</span></p>
            )}
            <div className="mt-1.5"><CopyReference reference={product.reference} /></div>
            {isRealCatalogId(product.id) ? (
              reviewStats.count > 0 && <div className="mt-2.5"><Rating rating={reviewStats.average} count={reviewStats.count} size="md" /></div>
            ) : (
              product.rating && product.reviewCount && <div className="mt-2.5"><Rating rating={product.rating} count={product.reviewCount} size="md" /></div>
            )}
          </div>
          <PriceDisplay price={dynamicPrice.price} oldPrice={dynamicPrice.oldPrice ?? product.oldPrice} size="lg" />
          <QuantityPriceNote product={product} selected={variants} />
          {product.saleMode && <p className="-mt-3 text-xs text-ink/50">{formatFCFA(dynamicPrice.price)} / {fabricSaleModeUnit[product.saleMode]}</p>}
          {product.availabilityStatus && (
            <span className="inline-flex w-fit items-center gap-1 rounded-md bg-burgundy/10 px-2.5 py-1 text-xs font-semibold text-burgundy">
              {fabricAvailabilityLabels[product.availabilityStatus]}
            </span>
          )}
          {outOfStock ? null : (lowStock && !product.saleMode) ? <p className="text-sm font-medium text-burgundy">{product.stock === 1 ? 'Dernier exemplaire disponible' : `Plus que ${product.stock} disponibles`}</p> : null}
          {product.variants.length > 0 && <div className="border-t border-ink/10 pt-5"><VariantSelector variants={product.variants} selected={variants} onChange={handleVariant} isValueSoldOut={isValueSoldOut} missing={missingOptions} /></div>}
          {variantSoldOut && <p className="flex items-center gap-1.5 text-sm font-semibold text-burgundy-ruby"><OctagonX size={16} strokeWidth={2.25} aria-hidden="true" /> Cette option est épuisée : choisissez-en une autre.</p>}
          <div className="space-y-4">
            {isBaya && (
              <div>
                <label htmlFor="waist-cm" className="mb-1.5 block text-xs font-semibold text-ink/70">{WAIST_LABEL} <span className="text-burgundy" aria-hidden="true">*</span></label>
                <input
                  id="waist-cm"
                  ref={waistRef}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  required
                  aria-required="true"
                  aria-invalid={waistMsg ? 'true' : 'false'}
                  aria-describedby="waist-cm-hint"
                  placeholder="Ex. 82"
                  value={waistText}
                  onChange={(e) => { setWaistText(e.target.value); setWaistMsg(''); }}
                  onBlur={() => { if (waistText.trim()) setWaistMsg(waistError(waistText) ?? ''); }}
                  className={`w-40 rounded-lg border bg-white px-3 py-2.5 text-base text-ink focus:outline-none focus:ring-2 focus:ring-burgundy/20 ${waistMsg ? 'border-red-600 !bg-red-50' : 'border-ink/20 focus:border-burgundy'}`}
                />
                <p id="waist-cm-hint" className="mt-1.5 text-xs leading-relaxed text-ink/55">{WAIST_HINT}</p>
                {waistMsg && <p role="alert" className="to-fix-text mt-1">{waistMsg}</p>}
              </div>
            )}
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-ink/70">Quantité</span>
              {product.saleMode ? (
                <div data-fabric-qty="" className={`inline-flex items-center rounded-lg border ${qtyError ? 'border-red-600 bg-red-50' : 'border-ink/20'}`}>
                  <button
                    onClick={() => applyFabricQty(product.saleMode!, +(qty - fabricQuantityRules[product.saleMode!].step).toFixed(2))}
                    disabled={qty <= fabricQuantityRules[product.saleMode].min}
                    aria-label="Diminuer la quantité"
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"
                  ><Minus size={15} /></button>
                  <span className="flex items-center gap-1 px-0.5">
                    <input
                      type="text"
                      inputMode={product.saleMode === 'piece' ? 'numeric' : 'decimal'}
                      value={qtyText}
                      onChange={(e) => handleFabricQtyInput(product.saleMode!, e.target.value)}
                      onBlur={() => { if (!qtyError && qtyText.trim() !== '') setQtyText(formatFabricQuantity(qty)); }}
                      aria-label="Quantité"
                      className="w-12 border-0 bg-transparent text-center text-base font-medium text-ink focus:outline-none focus:ring-0"
                    />
                    <span className="text-sm font-medium text-ink/60">{fabricSaleModeUnit[product.saleMode]}</span>
                  </span>
                  <button
                    onClick={() => applyFabricQty(product.saleMode!, +(qty + fabricQuantityRules[product.saleMode!].step).toFixed(2))}
                    disabled={qty >= fabricQuantityRules[product.saleMode].max}
                    aria-label="Augmenter la quantité"
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"
                  ><Plus size={15} /></button>
                </div>
              ) : (
                <div className="inline-flex items-center rounded-lg border border-ink/20">
                  <button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Diminuer la quantité" className="flex h-10 w-10 items-center justify-center text-ink/60 hover:text-ink"><Minus size={15} /></button>
                  <span className="w-10 text-center text-sm font-medium">{qty}</span>
                  <button onClick={() => setQty((q) => (maxQty !== null ? Math.min(maxQty, q + 1) : q + 1))} disabled={maxQty !== null && qty >= maxQty} aria-label="Augmenter la quantité" className="flex h-10 w-10 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"><Plus size={15} /></button>
                </div>
              )}
            </div>
            {/* Live preview only — create_order() recomputes and validates
                this server-side, exactly like every other price on Ezial.
                Hidden while the typed quantity isn't valid, rather than
                showing a total that doesn't match what's in the field. */}
            {product.saleMode && !fabricQtyInvalid && (
              <p className="text-sm font-medium text-ink/70">Total : <span className="text-base font-bold text-burgundy">{formatFCFA(dynamicPrice.price * qty)}</span></p>
            )}
            {product.saleMode && qtyError && <p className="to-fix-text">{qtyError}</p>}
            {error && <p className="to-fix-text">{error}</p>}
          </div>
          {/* Barre d'achat : fixée en bas de l'écran sur téléphone (stable,
              masquée pendant la saisie), intégrée à la page sur iPad et ordinateur. */}
          {pendingDate ? (
            <AvailabilityNotice productId={product.id} availableFrom={pendingDate} productUrl={productPath(product)} />
          ) : outOfStock && isRealCatalogId(product.id) ? (
            <AvailabilityNotice productId={product.id} productUrl={productPath(product)} />
          ) : cannotOrderFrom(shop) ? (
            <p className="flex items-start gap-2 rounded-lg border border-ink/10 bg-cream/50 px-3.5 py-3 text-sm text-ink/70"><Truck size={18} className="mt-0.5 flex-shrink-0 text-burgundy" aria-hidden="true" /> <span><span className="font-semibold text-ink">Pas encore disponible à la commande.</span> Cette boutique prépare sa livraison. Gardez l’article dans vos favoris.</span></p>
          ) : (
          <MobileBuyBar>
            {soldOut ? (
              <button type="button" disabled className="btn-shop min-w-0 flex-1 cursor-not-allowed whitespace-nowrap !border-burgundy-ruby !bg-burgundy-ruby !px-3 !text-sm !font-extrabold uppercase !opacity-100 sm:!text-[15px]"><OctagonX size={18} strokeWidth={2.25} aria-hidden="true" /> Épuisé · Sold out</button>
            ) : (
              <>
                <button onClick={() => handleAdd(false)} className="btn-shop min-w-0 flex-1 whitespace-nowrap !px-3 !text-sm sm:!text-[15px]">{added ? <><Check size={17} /> Ajouté</> : <><ShoppingBag size={17} aria-hidden="true" /> Ajouter au panier</>}</button>
                <button onClick={() => handleAdd(true)} className="btn-shop-line flex-none whitespace-nowrap !px-4 !text-sm sm:!text-[15px]">Acheter maintenant</button>
              </>
            )}
          </MobileBuyBar>
          )}
          <AttentionNotice notice={notice} onClose={hideNotice} />
          {sheet && <AddedToCartSheet product={product} photo={productPhoto(product, variants)} total={sheet.total} detail={sheet.detail} onClose={closeSheet} />}
          {/* Delivery promise (src/shared/siteInfo.js) — information only,
              the order flow and delivery fee are unchanged. */}
          {shop && !isDeliverable(shop) && shop.pickupEnabled && (
            <p className="flex items-start gap-3 rounded-lg border border-ink/10 bg-cream/50 px-3.5 py-3 text-sm text-ink/70"><Store size={18} className="flex-shrink-0 text-burgundy" aria-hidden="true" /> <span><span className="font-semibold text-ink">Retrait en boutique seulement</span>{shop.address ? `, ${shop.address}` : ''}</span></p>
          )}
          {gift && <GiftNote gift={gift} title="Offert avec cet article" />}
          {isFinalSale(product.category, product.subcategory) && (
            <p className="flex items-start gap-3 rounded-lg border border-ink/10 bg-cream/50 px-3.5 py-3 text-sm text-ink/70"><Info size={18} className="flex-shrink-0 text-burgundy" aria-hidden="true" /> <span><span className="font-semibold text-ink">{FINAL_SALE_TITLE}</span>, sauf erreur de notre part. {product.category === 'lingerie' ? 'Vérifiez bien votre taille avant de commander.' : 'Vérifiez bien votre choix avant de commander.'}</span></p>
          )}
          {isUnopenedOnly(product.category) && (
            <p className="flex items-start gap-3 rounded-lg border border-ink/10 bg-cream/50 px-3.5 py-3 text-sm text-ink/70"><Info size={18} className="flex-shrink-0 text-burgundy" aria-hidden="true" /> <span><span className="font-semibold text-ink">Repris seulement s’il n’est pas ouvert</span>, sauf erreur de notre part.</span></p>
          )}
          {product.urgentOk === false && (
            <p className="flex items-start gap-3 rounded-lg border border-burgundy/20 bg-burgundy/5 px-3.5 py-3 text-sm text-ink/75"><Clock size={18} className="flex-shrink-0 text-burgundy" aria-hidden="true" /> <span><span className="font-semibold text-ink">{readyText(product.readyDays) ? `Article ${readyText(product.readyDays)}` : 'Article préparé sur quelques jours'}.</span> Pas de livraison urgente.</span></p>
          )}
          {(!shop || isDeliverable(shop)) && <div className="flex items-center gap-3 rounded-lg border border-ink/10 bg-cream/50 px-3.5 py-3">
            <Truck size={18} className="flex-shrink-0 text-burgundy" aria-hidden="true" />
            <p className="text-sm leading-snug text-ink/70">
              <span className="font-semibold text-ink">Livraison dès {DELIVERY.fromFeeLabel}</span>, {product.urgentOk === false ? 'dès que l’article est prêt,' : `en ${DELIVERY.delay}`} à {DELIVERY.area}
            </p>
          </div>}
          <FreeDeliveryNote product={product} />
          <LotOfferNote product={{ id: product.id, shopId: product.shopId, category: product.category, subcategory: product.subcategory, price: product.price }} />
          {product.pickup && (
            <div className="rounded-lg border border-ink/10 px-3.5 py-3">
              <div className="flex items-center gap-3 text-sm text-ink/75"><Store size={18} className="flex-shrink-0 text-burgundy" aria-hidden="true" /><span>{product.pickup}</span></div>
            </div>
          )}
          <div id="avis" className="scroll-mt-24 border-t border-ink/10 pt-5">
            <div className="flex gap-6 border-b border-ink/10">
              {tabs.map((t) => {
                const count = isRealCatalogId(product.id) ? reviewStats.count : product.reviewCount;
                return <button key={t} onClick={() => openTab(t)} className={`whitespace-nowrap border-b-2 pb-2.5 text-sm font-semibold transition-colors ${tab === t ? 'border-burgundy text-burgundy' : 'border-transparent text-ink/45 hover:text-ink'}`}>{t}{t === 'Avis' && count ? ` (${count})` : ''}</button>;
              })}
            </div>
            <div className="py-5 text-sm text-ink/70">
              {tab === 'Description' && (
                <div className="space-y-5">
                  {/* Retours à la ligne et paragraphes du vendeur conservés, en texte brut (jamais de HTML). */}
                  <div className="space-y-3">{textParagraphs(product.description).map((par, i) => <p key={i} className="whitespace-pre-line">{par}</p>)}</div>
                  {product.details.length > 0 && (
                    <div className="border-t border-ink/10 pt-5">
                      <h3 className="mb-3 text-sm font-semibold text-ink">Caractéristiques</h3>
                      <dl className="divide-y divide-ink/10 border-y border-ink/10">{product.details.map((d) => <div key={d.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 py-2.5"><dt className="text-ink/50">{d.label}</dt><dd className="font-medium text-ink">{d.value}</dd></div>)}</dl>
                    </div>
                  )}
                </div>
              )}
              {tab === 'Avis' && (
                isRealCatalogId(product.id) ? (
                  <div className="space-y-6">
                    {customerUser ? (
                      (!myExistingReview || isEditingReview) && (
                      <div className="rounded-xl border border-line p-4 space-y-3">
                        <h3 className="text-sm font-semibold text-ink">{isEditingReview ? 'Modifier mon avis' : 'Donner mon avis'}</h3>
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button key={n} onClick={() => setMyRating(n)} type="button">
                              <Star size={22} className={n <= myRating ? 'fill-champagne text-champagne' : 'text-line'} />
                            </button>
                          ))}
                        </div>
                        <textarea className="input-field" rows={2} placeholder="Votre avis (facultatif)" value={myComment} onChange={(e) => setMyComment(e.target.value)} />
                        {isEditingReview && myExistingReview && myExistingReview.images.length > 0 && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-ink/45">Photos actuelles :</span>
                            {myExistingReview.images.map((img) => (
                              <SmartImage key={img.id} src={img.url} alt="" className="h-10 w-10 rounded object-cover" />
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <label className="btn-outline cursor-pointer text-xs">
                            <Camera size={13} /> Ajouter des photos ({myPhotos.length}/3)
                            <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => {
                              const files = Array.from(e.target.files ?? []).slice(0, 3 - myPhotos.length);
                              setMyPhotos((prev) => [...prev, ...files].slice(0, 3));
                            }} />
                          </label>
                          {myPhotos.map((f, i) => (
                            <div key={i} className="relative">
                              <SmartImage src={URL.createObjectURL(f)} alt="" className="h-10 w-10 rounded object-cover" />
                              <button onClick={() => setMyPhotos((prev) => prev.filter((_, idx) => idx !== i))} className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-ink text-white"><X size={10} /></button>
                            </div>
                          ))}
                        </div>
                        {reviewError && <p className="text-xs text-burgundy">{reviewError}</p>}
                        <div className="flex items-center gap-3">
                          <button onClick={() => void handleSubmitReview()} disabled={reviewSubmitting} className="btn-primary">
                            {reviewSubmitting ? <Loader2 size={15} className="animate-spin" /> : 'Publier'}
                          </button>
                          {isEditingReview && (
                            <button onClick={() => setIsEditingReview(false)} className="btn-outline">Annuler</button>
                          )}
                          {reviewSaved && <span className="flex items-center gap-1 text-sm text-green-600"><Check size={14} /> Avis enregistré</span>}
                        </div>
                      </div>
                      )
                    ) : (
                      <p className="text-sm text-ink/50">
                        <button onClick={() => navigate('/profil')} className="font-medium text-burgundy hover:underline">Connectez-vous</button> pour laisser un avis.
                      </p>
                    )}

                    {reviews.length === 0 ? <p className="text-ink/50">Aucun avis pour l'instant.</p> : reviews.map((rev) => (
                      <div key={rev.id} className="border-b border-line pb-4 last:border-0">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-ink">{rev.userId ? 'Client Ezial' : 'Utilisateur introuvable'}</span>
                            {/* Vrai pour chaque avis : la base n'accepte un avis que d'un client ayant reçu le produit (has_received_product). */}
                            <span className="flex items-center gap-1 rounded-full bg-cream px-2 py-0.5 text-[10px] font-semibold text-ink/60"><ShieldCheck size={11} /> Achat vérifié</span>
                          </div>
                          <span className="text-xs text-ink/40">{new Date(rev.createdAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </div>
                        <div className="mt-1.5"><Rating rating={rev.rating} showCount={false} /></div>
                        {rev.comment && <p className="mt-2 text-sm text-ink/70">{rev.comment}</p>}
                        {rev.images.length > 0 && (
                          <div className="mt-2 flex gap-2">
                            {rev.images.map((img) => (
                              <button key={img.id} onClick={() => setEnlargedReviewImage(img.url)} className="block">
                                <SmartImage src={img.url} alt="" className="h-16 w-16 rounded-lg object-cover" />
                              </button>
                            ))}
                          </div>
                        )}
                        {customerUser?.id === rev.userId ? (
                          <div className="mt-2 flex items-center gap-3">
                            <button onClick={() => startEditReview(rev)} className="text-xs font-medium text-ink/60 hover:underline">Modifier mon avis</button>
                            <button onClick={() => void handleDeleteReview(rev.id)} className="text-xs font-medium text-burgundy hover:underline">Supprimer mon avis</button>
                          </div>
                        ) : customerUser && (
                          <div className="mt-2">
                            <button onClick={() => setReportingReviewId(rev.id)} className="text-xs font-medium text-ink/40 hover:text-burgundy hover:underline">Signaler cet avis</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-5">{product.reviews.length === 0 ? <p className="text-ink/50">Aucun avis pour l'instant.</p> : product.reviews.map((rev) => (
                    <div key={rev.id} className="border-b border-line pb-4 last:border-0">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2"><span className="text-sm font-medium text-ink">{rev.author}</span>{rev.verified && <span className="rounded-full bg-cream px-2 py-0.5 text-[10px] font-semibold text-ink/60">Achat vérifié</span>}</div>
                        <span className="text-xs text-ink/40">{rev.date}</span>
                      </div>
                      <div className="mt-1.5"><Rating rating={rev.rating} showCount={false} /></div>
                      <p className="mt-2 text-sm text-ink/70">{rev.text}</p>
                      {rev.hasPhotos && <div className="mt-2 flex gap-2"><div className="h-16 w-16 rounded-lg bg-cream" /><div className="h-16 w-16 rounded-lg bg-cream" /></div>}
                    </div>
                  ))}</div>
                )
              )}
            </div>
          </div>
        </div>
      </div>
      {similarProducts.length > 0 && (
        <section className="mt-16">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="section-title">Vous aimerez aussi</h2>
            <button onClick={() => navigate(`${productPath(product)}/similaires`)} className="btn-see-all">Voir tout <ChevronRight size={14} aria-hidden="true" /></button>
          </div>
          <ProductCarousel products={similarProducts} />
        </section>
      )}
      {sameShopProducts.length > 0 && shop && (
        <section className="mt-16">
          <div className="mb-5 flex items-center justify-between gap-3">
            <h2 className="section-title min-w-0">Aussi chez {shop.name}</h2>
            <button type="button" onClick={() => navigate(shopPath(shop))} aria-label={`Voir la boutique ${shop.name}`} className="btn-see-all">Voir la boutique <ChevronRight size={14} aria-hidden="true" /></button>
          </div>
          <ProductCarousel products={sameShopProducts} />
        </section>
      )}
      {enlargedReviewImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setEnlargedReviewImage(null)}>
          <button onClick={() => setEnlargedReviewImage(null)} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-ink" aria-label="Fermer"><X size={18} /></button>
          <img src={enlargedReviewImage} alt="Photo de l'avis agrandie" className="max-h-[85vh] max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
      {reportingReviewId && (
        <ReviewReportModal onCancel={() => setReportingReviewId(null)} onConfirm={handleReportReview} />
      )}
    </div>
  );
}

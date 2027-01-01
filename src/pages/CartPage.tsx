import GiftNote from '@/components/GiftNote';
import { cartGifts } from '@/lib/productServiceCore';
import { optionTitle } from '@/lib/variantValues';
import OrderToPay from '@/components/OrderToPay';
import { useEffect, useRef } from 'react';
import { trackCommerce } from '@/lib/tracking';
import { linesToTrackItems } from '@/lib/trackingItems';
import { useApp } from '@/store/AppContext';
import WaistEditor from '@/components/WaistEditor';
import AttentionNotice from '@/components/AttentionNotice';
import { goToProblem, useAttentionNotice } from '@/lib/useAttentionNotice';
import { isBayaProduct, lineNeedsWaist, optionsLine } from '@/lib/waistMeasure';
import { shopPath } from '@/lib/shopUrl';
import { productPath } from '@/lib/productUrl';
import { formatFCFA, isRealCatalogId, getVariantPrice } from '@/data/products';
import { fabricQuantityRules, fabricSaleModeUnit, formatFabricQuantity } from '@/data/categories';
import { getShop } from '@/data/shops';
import { Plus, Minus, Trash2, ShoppingBag, ChevronRight, ArrowLeftRight, Bookmark, AlertTriangle } from 'lucide-react';
import PriceDisplay from '@/components/PriceDisplay';
import SmartImage from '@/components/SmartImage';
import { availableStock, lineStockIssue, lineStockMessage } from '@/lib/cartStock';
import { useGuestCheckout } from '@/lib/guestCheckout';
import { useOrderingStatus, ORDERING_CLOSED_TITLE, ORDERING_CLOSED_TEXT } from '@/lib/orderingStatus';
import { productPhoto } from '@/lib/colorPhotoCore';

export default function CartPage() {
  const { cart, removeFromCart, updateQuantity, updateWaist, cartSubtotal, cartLotDiscount, navigate, saveForLater, savedItems, moveToCart, removeFromSaved, catalogProducts, customerUser } = useApp();
  const guest = useGuestCheckout(!customerUser);
  const ordering = useOrderingStatus();
  const orderingClosed = ordering?.open === false;
  const hasMockItem = cart.some((item) => !isRealCatalogId(item.productId));
  // Baya sans mesure valide : on ne peut pas commander (le serveur revérifie aussi).
  const missingWaist = cart.some((item) => lineNeedsWaist(item, catalogProducts.find((p) => p.id === item.productId)));
  // Article devenu épuisé, ou quantité au-delà du stock : signalé sur sa ligne
  // et commande bloquée (create_order() le refuserait de toute façon).
  const hasStockIssue = cart.some((item) => lineStockIssue(catalogProducts.find((p) => p.id === item.productId), item, getShop(item.shopId)) !== null);

  // Bouton toujours actif : s'il y a un problème, on le dit et on montre l'article concerné.
  const { notice, show: showNotice, hide: hideNotice } = useAttentionNotice();
  const goToCheckout = () => {
    const problem = hasMockItem ? 'Retirez les produits de démonstration pour commander.'
      : missingWaist ? 'Indiquez le tour de taille de la baya pour continuer.'
      : hasStockIssue ? 'Un article est épuisé ou en stock insuffisant : retirez-le ou réduisez la quantité.' : null;
    if (!problem) { navigate('/checkout'); return; }
    showNotice(problem);
    goToProblem('[data-cart-problem]');
  };

  // Panier consulté : une fois par visite de la page, seulement s'il contient des articles.
  const viewCartSent = useRef(false);
  useEffect(() => {
    if (viewCartSent.current || cart.length === 0 || catalogProducts.length === 0) return;
    viewCartSent.current = true;
    trackCommerce({ type: 'view_cart', items: linesToTrackItems(cart, catalogProducts) });
  }, [cart, catalogProducts]);

  if (cart.length === 0 && savedItems.length === 0) {
    return (
      <div className="container-pro py-12">
        <h1 className="section-title mb-8">Mon panier</h1>
        <OrderToPay />
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <ShoppingBag size={42} className="text-ink/20" />
          <p className="mt-4 text-sm text-ink/60">Votre panier est vide</p>
          <button onClick={() => navigate('/')} className="btn-primary mt-6">Découvrir les produits</button>
        </div>
      </div>
    );
  }

  const groups: Record<string, { item: typeof cart[0]; index: number }[]> = {};
  cart.forEach((item, idx) => { (groups[item.shopId] ??= []).push({ item, index: idx }); });

  return (
    <div className="container-pro py-8">
      <h1 className="section-title mb-8">Mon panier</h1>
      <AttentionNotice notice={notice} onClose={hideNotice} />

      {cart.length === 0 ? (
        <div className="card p-8 text-center mb-6">
          <p className="text-sm text-ink/60">Panier vide. Vos articles sauvegardés sont ci-dessous.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            {Object.entries(groups).map(([shopId, entries]) => {
              const shop = getShop(shopId);
              return (
                <div key={shopId} className="card p-5">
                  {shop && (
                    <button onClick={() => navigate(shopPath(shop))} className="mb-4 block text-[11px] font-semibold uppercase tracking-wider text-ink/50 hover:text-burgundy">
                      {shop.name}
                    </button>
                  )}
                  <div className="space-y-4">
                    {entries.map(({ item, index }) => {
                      const product = catalogProducts.find((p) => p.id === item.productId);
                      if (!product) return null;
                      const isMock = !isRealCatalogId(item.productId);
                      const unitPrice = item.unitPrice ?? product.price;
                      const { oldPrice: unitOldPrice } = getVariantPrice(product, item.variants);
                      const lineOldTotal = unitOldPrice ? unitOldPrice * item.quantity : undefined;
                      const rules = product.saleMode ? fabricQuantityRules[product.saleMode] : null;
                      const stockIssue = lineStockIssue(product, item, shop);
                      const lineMax = rules ? null : availableStock(product, item.variants, item.variantId);
                      return (
                        <div
                          key={index}
                          data-cart-problem={isMock || stockIssue || lineNeedsWaist(item, product) ? '' : undefined}
                          className={`flex gap-4 ${notice && (isMock || stockIssue || lineNeedsWaist(item, product)) ? 'to-fix' : ''}`}
                        >
                          <SmartImage src={productPhoto(product, item.variants)} alt="" className="h-24 w-20 flex-shrink-0 rounded-lg object-cover" />
                          <div className="flex-1 min-w-0">
                            <button onClick={() => navigate(productPath(product))} className="text-sm font-medium text-ink leading-snug line-clamp-2 hover:text-burgundy">{product.name}</button>
                            {isMock && (
                              <p className="mt-1 flex items-center gap-1 text-xs font-medium text-burgundy">
                                <AlertTriangle size={12} /> Démo : à retirer
                              </p>
                            )}
                            {Object.entries(item.variants).map(([k, v]) => <p key={k} className="text-xs text-ink/45 mt-0.5">{optionTitle(k, [v])}: {v}</p>)}
                            {isBayaProduct(product) && <WaistEditor value={item.waistCm} onSave={(cm) => updateWaist(index, cm)} />}
                            {stockIssue && (
                              <p role="alert" className="mt-1 flex items-center gap-1 text-xs font-medium text-burgundy">
                                <AlertTriangle size={12} /> {lineStockMessage(stockIssue)}
                              </p>
                            )}
                            <div className="mt-3 flex items-center justify-between">
                              <div className="flex items-center border border-line rounded-full">
                                <button
                                  onClick={() => updateQuantity(index, +(item.quantity - (rules?.step ?? 1)).toFixed(2), rules?.min ?? 1)}
                                  disabled={rules ? item.quantity <= rules.min : false}
                                  className="flex h-8 w-8 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"
                                ><Minus size={14} /></button>
                                <span className="px-1 text-center text-sm font-medium whitespace-nowrap">
                                  {rules ? `${formatFabricQuantity(item.quantity)} ${fabricSaleModeUnit[product.saleMode!]}` : item.quantity}
                                </span>
                                <button
                                  onClick={() => updateQuantity(index, +(item.quantity + (rules?.step ?? 1)).toFixed(2), rules?.min ?? 1)}
                                  disabled={rules ? item.quantity >= rules.max : (lineMax !== null && item.quantity >= lineMax)}
                                  className="flex h-8 w-8 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"
                                ><Plus size={14} /></button>
                              </div>
                              <div className="flex items-center gap-3">
                                <PriceDisplay price={unitPrice * item.quantity} oldPrice={lineOldTotal} size="sm" />
                              </div>
                            </div>
                            <div className="mt-2 flex items-center gap-4">
                              <button onClick={() => saveForLater(index)} className="flex items-center gap-1 text-xs font-medium text-ink/50 hover:text-burgundy transition-colors">
                                <Bookmark size={13} /> Sauvegarder
                              </button>
                              <button onClick={() => removeFromCart(index)} className="flex items-center gap-1 text-xs font-medium text-ink/50 hover:text-burgundy transition-colors">
                                <Trash2 size={13} /> Retirer
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="lg:sticky lg:top-[90px] lg:self-start">
            <div className="card p-5 space-y-3">
              <h2 className="font-display text-lg font-semibold">Récapitulatif</h2>
              {cartGifts(cart, catalogProducts).map((g) => <GiftNote key={g.id} gift={g} />)}
              <div className="flex justify-between text-sm"><span className="text-ink/60">Sous-total</span><span className="font-medium text-ink">{formatFCFA(cartSubtotal + cartLotDiscount)}</span></div>
              {cartLotDiscount > 0 && <div className="flex justify-between gap-3 text-sm text-green-700"><span>Prix par quantité</span><span className="font-medium">-{formatFCFA(cartLotDiscount)}</span></div>}
              <div className="flex justify-between text-sm"><span className="text-ink/60">Livraison</span><span className="text-ink/50">À l'étape suivante</span></div>
              <div className="border-t border-line pt-3 flex justify-between"><span className="font-medium text-ink">Total estimé</span><span className="font-semibold text-ink">{formatFCFA(cartSubtotal)}</span></div>
              {hasMockItem && (
                <p className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-2.5 text-xs text-burgundy">
                  <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                  Retirez les produits de démonstration pour commander.
                </p>
              )}
              {missingWaist && (
                <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-2.5 text-xs text-burgundy">
                  <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                  Indiquez le tour de taille de la baya.
                </p>
              )}
              {hasStockIssue && (
                <p role="alert" className="flex items-start gap-1.5 rounded-lg bg-burgundy/5 p-2.5 text-xs text-burgundy">
                  <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
                  Article épuisé ou stock insuffisant : retirez-le ou réduisez la quantité.
                </p>
              )}
              {orderingClosed && (
                <p role="status" className="rounded-lg bg-burgundy/5 p-3 text-xs leading-relaxed text-burgundy">
                  <span className="font-semibold">{ORDERING_CLOSED_TITLE}.</span> {ORDERING_CLOSED_TEXT}
                </p>
              )}
              <button onClick={goToCheckout} disabled={orderingClosed} className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed">Passer la commande <ChevronRight size={16} /></button>
              {!customerUser && guest === 'open' && <p className="text-center text-xs text-ink/60">Sans créer de compte : nom, téléphone, adresse, c’est tout.</p>}
              <button onClick={() => navigate('/')} className="btn-ghost w-full">Continuer mes achats</button>
            </div>
          </div>
        </div>
      )}

      {/* Saved items section */}
      {savedItems.length > 0 && (
        <div className="mt-10">
          <h2 className="font-display text-lg font-semibold mb-4 flex items-center gap-2"><Bookmark size={18} className="text-ink/40" /> Sauvegardés</h2>
          <div className="space-y-3">
            {savedItems.map((saved, idx) => {
              const product = catalogProducts.find((p) => p.id === saved.productId);
              if (!product) return null;
              const shop = getShop(saved.shopId);
              return (
                <div key={idx} className="card p-4 flex items-center gap-4">
                  <SmartImage src={productPhoto(product, saved.variants)} alt="" className="h-16 w-14 flex-shrink-0 rounded-lg object-cover" />
                  <div className="flex-1 min-w-0">
                    <button onClick={() => navigate(productPath(product))} className="text-sm font-medium text-ink line-clamp-1 hover:text-burgundy">{product.name}</button>
                    {shop && <p className="text-xs text-ink/50">{shop.name}</p>}
                    {Object.entries(saved.variants).map(([k, v]) => <p key={k} className="text-xs text-ink/40">{k}: {v}</p>)}
                    {saved.waistCm !== undefined && <p className="text-xs text-ink/40">{optionsLine({}, saved.waistCm)}</p>}
                    <div className="mt-1">
                      <PriceDisplay
                        price={(saved.unitPrice ?? product.price) * saved.quantity}
                        oldPrice={(() => { const { oldPrice } = getVariantPrice(product, saved.variants); return oldPrice ? oldPrice * saved.quantity : undefined; })()}
                        size="sm"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 flex-shrink-0">
                    <button onClick={() => moveToCart(idx)} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink hover:border-ink/30 transition-colors">
                      <ArrowLeftRight size={13} /> Au panier
                    </button>
                    <button onClick={() => removeFromSaved(idx)} className="flex items-center gap-1 text-xs text-ink/40 hover:text-burgundy transition-colors">
                      <Trash2 size={13} /> Retirer
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

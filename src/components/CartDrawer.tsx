import GiftNote from '@/components/GiftNote';
import { cartGifts } from '@/lib/productServiceCore';
import { optionTitle } from '@/lib/variantValues';
import OrderToPay from './OrderToPay';
import { X, ShoppingBag, Plus, Minus, Trash2 } from 'lucide-react';
import WaistEditor from './WaistEditor';
import { isBayaProduct, lineNeedsWaist } from '@/lib/waistMeasure';
import { shopPath } from '@/lib/shopUrl';
import { useApp, type CartItem } from '@/store/AppContext';
import { formatFCFA, getVariantPrice } from '@/data/products';
import { fabricQuantityRules, fabricSaleModeUnit, formatFabricQuantity } from '@/data/categories';
import { getShop } from '@/data/shops';
import PriceDisplay from './PriceDisplay';
import SmartImage from './SmartImage';
import { availableStock, lineStockIssue, lineStockMessage } from '@/lib/cartStock';
import { useBackToClose } from '@/lib/useBackToClose';
import { productPhoto } from '@/lib/colorPhotoCore';

interface CartRow extends CartItem { index: number; }

export default function CartDrawer() {
  const { cartOpen, setCartOpen, cart, removeFromCart, updateQuantity, updateWaist, cartSubtotal, cartLotDiscount, navigate, catalogProducts } = useApp();
  // Bouton « retour » d'Android : ferme le panier au lieu de quitter la page.
  useBackToClose(cartOpen, () => setCartOpen(false));
  if (!cartOpen) return null;

  // Article devenu épuisé (ou quantité au-delà du stock) : signalé sur sa
  // ligne et paiement bloqué tant qu'il n'est pas retiré ou réduit.
  const hasStockIssue = cart.some((item) => lineStockIssue(catalogProducts.find((p) => p.id === item.productId), item, getShop(item.shopId)) !== null);
  const groups: Record<string, CartRow[]> = {};
  cart.forEach((item, idx) => { (groups[item.shopId] ??= []).push({ ...item, index: idx }); });

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-ink/30 fade-in" onClick={() => setCartOpen(false)} />
      <div className="absolute right-0 top-0 h-full w-full max-w-md bg-white shadow-2xl flex flex-col slide-up">
        <div className="flex items-center justify-between border-b border-line px-5 py-4 pt-[calc(1rem+env(safe-area-inset-top))]">
          <div className="flex items-center gap-2"><ShoppingBag size={20} className="text-ink" /><h3 className="font-display text-base font-semibold">Mon panier</h3></div>
          <button onClick={() => setCartOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-cream"><X size={20} /></button>
        </div>
        {cart.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <OrderToPay onOpen={() => setCartOpen(false)} />
            <ShoppingBag size={36} className="text-ink/20" /><p className="text-sm text-ink/60">Votre panier est vide.</p>
            <button onClick={() => { setCartOpen(false); navigate('/'); }} className="btn-outline mt-2">Découvrir les produits</button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
              {Object.entries(groups).map(([shopId, items]) => {
                const shop = getShop(shopId);
                return (
                  <div key={shopId}>
                    {shop && <button onClick={() => { setCartOpen(false); navigate(shopPath(shop)); }} className="mb-3 block text-[11px] font-semibold uppercase tracking-wider text-ink/50 hover:text-burgundy">{shop.name}</button>}
                    <div className="space-y-3">
                      {items.map((item) => { const product = catalogProducts.find((p) => p.id === item.productId); if (!product) return null;
                        const unitPrice = item.unitPrice ?? product.price;
                        const { oldPrice: unitOldPrice } = getVariantPrice(product, item.variants);
                        const lineOldTotal = unitOldPrice ? unitOldPrice * item.quantity : undefined;
                        const rules = product.saleMode ? fabricQuantityRules[product.saleMode] : null;
                        const stockIssue = lineStockIssue(product, item, shop);
                        const lineMax = rules ? null : availableStock(product, item.variants, item.variantId);
                        return (
                        <div key={item.index} className="flex gap-3">
                          <SmartImage src={productPhoto(product, item.variants)} alt="" className="h-20 w-16 flex-shrink-0 rounded-lg object-cover" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-ink leading-snug line-clamp-2">{product.name}</p>
                            {Object.entries(item.variants).map(([k, v]) => <p key={k} className="text-xs text-ink/45 mt-0.5">{optionTitle(k, [v])}: {v}</p>)}
                            {isBayaProduct(product) && <WaistEditor size="sm" value={item.waistCm} onSave={(cm) => updateWaist(item.index, cm)} />}
                            {stockIssue && <p role="alert" className="mt-1 text-xs font-medium text-burgundy">{lineStockMessage(stockIssue)}</p>}
                            <div className="mt-2 flex items-center justify-between">
                              <div className="flex items-center border border-line rounded-full">
                                <button
                                  onClick={() => updateQuantity(item.index, +(item.quantity - (rules?.step ?? 1)).toFixed(2), rules?.min ?? 1)}
                                  disabled={rules ? item.quantity <= rules.min : false}
                                  className="flex h-7 w-7 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"
                                ><Minus size={13} /></button>
                                <span className="px-1 text-center text-xs font-medium whitespace-nowrap">
                                  {rules ? `${formatFabricQuantity(item.quantity)} ${fabricSaleModeUnit[product.saleMode!]}` : item.quantity}
                                </span>
                                <button
                                  onClick={() => updateQuantity(item.index, +(item.quantity + (rules?.step ?? 1)).toFixed(2), rules?.min ?? 1)}
                                  disabled={rules ? item.quantity >= rules.max : (lineMax !== null && item.quantity >= lineMax)}
                                  className="flex h-7 w-7 items-center justify-center text-ink/60 hover:text-ink disabled:opacity-30"
                                ><Plus size={13} /></button>
                              </div>
                              <div className="flex items-center gap-3">
                                <PriceDisplay price={unitPrice * item.quantity} oldPrice={lineOldTotal} size="sm" />
                                <button onClick={() => removeFromCart(item.index)} className="text-ink/30 hover:text-burgundy"><Trash2 size={16} /></button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ); })}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="border-t border-line px-5 py-4 space-y-3">
              {cartGifts(cart, catalogProducts).map((g) => <GiftNote key={g.id} gift={g} />)}
              {cartLotDiscount > 0 && <div className="flex justify-between gap-3 text-sm text-green-700"><span>Prix par quantité</span><span className="font-medium">-{formatFCFA(cartLotDiscount)}</span></div>}
              <div className="flex items-center justify-between"><span className="text-sm text-ink/60">Sous-total</span><span className="text-base font-semibold text-ink">{formatFCFA(cartSubtotal)}</span></div>
              <p className="text-xs text-ink/45">Hors livraison.</p>
              <button onClick={() => { setCartOpen(false); navigate('/panier'); }} className="btn-outline w-full">Voir le panier</button>
              {cart.some((item) => lineNeedsWaist(item, catalogProducts.find((p) => p.id === item.productId))) && (
                <p role="alert" className="text-xs text-burgundy">Indiquez le tour de taille de la baya.</p>
              )}
              {hasStockIssue && <p role="alert" className="text-xs text-burgundy">Article épuisé ou stock insuffisant.</p>}
              <button onClick={() => { setCartOpen(false); navigate('/checkout'); }} disabled={hasStockIssue || cart.some((item) => lineNeedsWaist(item, catalogProducts.find((p) => p.id === item.productId)))} className="btn-primary w-full disabled:opacity-50 disabled:cursor-not-allowed">Passer au paiement</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

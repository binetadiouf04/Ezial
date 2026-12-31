import { useState, useEffect, useCallback } from 'react';
import { usePro } from '../../ProContext';
import { fetchAdminOrderDetail, type AdminOrderDetail as AdminOrderDetailData, type AdminOrderItem } from '@/lib/supabaseAdminData';
import { formatFCFA } from '../../data';
import { paymentLabels } from '@/data/payments';
import { StatusChip } from '../../components/StatusChip';
import { useSupplierPrices } from '@/lib/useSupplierPrices';
import OrderItemCard from '../../components/OrderItemCard';
import { netProductsTotal } from '@/lib/moneySplitCore';
import OrderMoneySplit from '../../components/OrderMoneySplit';
import SellerCancelDialog from '../../components/SellerCancelDialog';
import DeliveryEditDialog from '../../components/DeliveryEditDialog';
import OrderReturnCard from '../../components/OrderReturnCard';
import GpHandoverCode from '../../components/GpHandoverCode';
import CollabStepCard from '../../components/CollabStepCard';
import { CustomerFixDialog, ItemFixDialog } from '../../components/OrderFixDialog';
import { isHqDelivery } from '@/lib/driverMissionsCore';
import { customerContactMessage } from '@/lib/orderReturnCore';
import { canSellerCancel } from '@/lib/sellerCancelCore';
import { restoreOrderShop } from '@/lib/supabaseSellerOrders';
import UrgentBadge from '@/components/UrgentBadge';
import { formatDeliveryWish } from '@/lib/deliveryDay';
import { ArrowLeft, Store, CreditCard, Phone, Loader2, Truck, Clock, Gift, Printer, Ban, RotateCcw, MessageCircle, Pencil } from 'lucide-react';
import { fetchAdminTrackingLink } from '@/lib/supabaseAdminFailedOrders';
import { trackingMessage } from '@/lib/failedOrdersCore';
import { telLink, whatsappLink } from '@/lib/sellerContactCore';
import { fetchTicket, type TicketDetail } from '@/lib/supabaseOps';
import ShippingLabelPrint from '@/components/labels/ShippingLabelPrint';

function formatDateTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function AdminOrderDetail({ orderId }: { orderId: string }) {
  const { navigate } = usePro();
  const [order, setOrder] = useState<AdminOrderDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [fixCustomer, setFixCustomer] = useState(false);
  const [fixItem, setFixItem] = useState<AdminOrderItem | null>(null);
  // Étiquette d'expédition : une commande = un colis (données du ticket, sans code secret de remise).
  const [labelTicket, setLabelTicket] = useState<TicketDetail | null>(null);
  const [labelLoading, setLabelLoading] = useState(false);
  const [labelError, setLabelError] = useState('');
  const [cancelShop, setCancelShop] = useState<string | null>(null);
  const [editDelivery, setEditDelivery] = useState(false);

  const [restoring, setRestoring] = useState<{ id: string; busy: boolean; error: string } | null>(null);

  const restore = async (id: string) => {
    setRestoring({ id, busy: true, error: '' });
    const r = await restoreOrderShop(id);
    if (!r.ok) { setRestoring({ id, busy: false, error: r.error ?? '' }); return; }
    setRestoring(null);
    void load();
  };

  const openLabel = async () => {
    setLabelLoading(true);
    setLabelError('');
    const result = await fetchTicket(orderId);
    setLabelLoading(false);
    if ('error' in result) setLabelError(result.error);
    else setLabelTicket(result);
  };
  // Cliente sans compte : son lien de suivi (avec le code de livraison), à lui renvoyer sur WhatsApp.
  const prices = useSupplierPrices([orderId], true, order);
  const [tracking, setTracking] = useState('');
  useEffect(() => { setTracking(''); if (order) void fetchAdminTrackingLink(orderId, order.orderNumber).then((l) => setTracking(l ?? '')); }, [order, orderId]);
  const trackingUrl = tracking && order ? whatsappLink(order.customerPhone, trackingMessage(order.customerName.split(' ')[0], tracking)) : null;
  const canFix = order !== null && !['delivered', 'picked_up', 'cancelled'].includes(order.status);
  const contactUrl = order ? whatsappLink(order.customerPhone, customerContactMessage(order.customerName.split(' ')[0], order.orderNumber)) : null;
  const closeLabel = useCallback(() => setLabelTicket(null), []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const detail = await fetchAdminOrderDetail(orderId);
      setOrder(detail);
      if (!detail) setLoadError('Commande introuvable.');
    } catch {
      setLoadError('Chargement impossible. Réessayez.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => { void load(); }, [load]);

  if (loading) {
    return <div className="py-16 text-center"><Loader2 size={20} className="mx-auto animate-spin text-ink/30" /></div>;
  }

  if (loadError || !order) {
    return (
      <div className="text-center py-16">
        <p className="text-sm text-ink/55">{loadError || 'Commande introuvable'}</p>
        <button onClick={() => navigate('/admin/commandes')} className="btn-outline mt-4">Retour</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <button onClick={() => navigate('/admin/commandes')} className="flex items-center gap-1.5 text-sm text-ink/50 hover:text-ink">
        <ArrowLeft size={16} /> Commandes
      </button>

      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="font-display text-xl font-semibold text-ink break-all">{order.orderNumber}</h1>
        <StatusChip status={order.status} size="md" />
        {order.urgentFee > 0 && <UrgentBadge />}
      </div>

      {contactUrl && (
        <div className="flex gap-2">
          <a href={contactUrl} target="_blank" rel="noopener noreferrer" className="btn-primary min-h-[44px] flex-1"><MessageCircle size={16} aria-hidden="true" /> WhatsApp</a>
          <a href={telLink(order.customerPhone)!} className="btn-outline min-h-[44px] flex-1"><Phone size={16} aria-hidden="true" /> Appeler</a>
        </div>
      )}
      <CollabStepCard orderId={order.id} onChanged={() => void load()} />
      <OrderReturnCard orderId={order.id} orderNumber={order.orderNumber} onDone={() => void load()} />

      <div className="space-y-2">
        <button type="button" onClick={() => void openLabel()} disabled={labelLoading} className="btn-outline">
          {labelLoading ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />} Imprimer l’étiquette
        </button>
        {labelError && <p className="rounded-lg bg-burgundy/5 p-3 text-sm text-burgundy">{labelError}</p>}
      </div>
      {labelTicket && <ShippingLabelPrint tickets={[labelTicket]} onClose={closeLabel} />}

      {/* Order info */}
      <div className="card p-5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-ink/45">Client</p>
            <p className="text-sm font-medium text-ink">{order.customerName}</p>
            {order.customerPhone && <p className="text-xs text-ink/45 flex items-center gap-1 mt-0.5"><Phone size={11} /> {order.customerPhone}</p>}
            {canFix && <button type="button" onClick={() => setFixCustomer(true)} className="mt-1 mr-4 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-burgundy"><Pencil size={15} aria-hidden="true" /> Corriger nom ou téléphone</button>}
            {trackingUrl && <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-burgundy"><MessageCircle size={15} aria-hidden="true" /> Envoyer le suivi</a>}
          </div>
          <div>
            <p className="text-xs text-ink/45">Date</p>
            <p className="text-sm font-medium text-ink">{formatDateTime(order.createdAt)}</p>
          </div>
          <div>
            <p className="text-xs text-ink/45">Paiement</p>
            <p className="text-sm font-medium text-ink flex items-center gap-1.5">
              <CreditCard size={14} className="text-ink/40" /> {paymentLabels[order.paymentMethod] ?? order.paymentMethod ?? '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-ink/45">Mode</p>
            <p className="text-sm font-medium text-ink">{order.fulfillmentType === 'pickup' ? 'Retrait boutique' : 'Livraison Ezial'}</p>
          </div>
        </div>
        <div className="border-t border-line pt-3 space-y-1.5">
          <div className="flex justify-between text-sm">
            <span className="text-ink/55">Total produits</span>
            <span className="font-medium text-ink">{formatFCFA(netProductsTotal(order.productsSubtotal, order.discountAmount, order.promoDiscount))}</span>
          </div>
          {order.promoDiscount > 0 && (
            <div className="flex justify-between gap-3 text-sm">
              <span className="text-ink/55">Réduction{order.promotionLabel && order.deliveryDiscount === 0 ? ` · ${order.promotionLabel}` : ''}</span>
              <span className="flex-shrink-0 font-medium text-green-700">- {formatFCFA(order.promoDiscount)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm">
            <span className="text-ink/55">Livraison Ezial</span>
            <span className="font-medium text-ink">{order.deliveryFee > 0 ? formatFCFA(order.deliveryFee) : 'Gratuit'}</span>
          </div>
          {order.deliveryDiscount > 0 && (
            <div className="flex justify-between gap-3 text-sm">
              <span className="text-ink/55">Livraison offerte{order.promotionLabel ? ` · ${order.promotionLabel}` : ''}</span>
              <span className="flex-shrink-0 font-medium text-green-700">- {formatFCFA(order.deliveryDiscount)}</span>
            </div>
          )}
          {order.urgentFee > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-ink/55">Livraison urgente</span>
              <span className="font-medium text-ink">{formatFCFA(order.urgentFee)}</span>
            </div>
          )}
          {order.giftWrap && (
            <div className="flex justify-between text-sm">
              <span className="text-ink/55">Emballage cadeau</span>
              <span className="font-medium text-ink">{formatFCFA(order.giftWrapFee)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm pt-1.5 border-t border-line">
            <span className="font-semibold text-ink">Total payé</span>
            <span className="font-semibold text-ink">{formatFCFA(order.totalAmount)}</span>
          </div>
        </div>
      </div>

      {/* Gift order — recipient info stays separate from the buyer's own
          (shown above); the message is surfaced here so the seller/admin
          can prepare the package accordingly. */}
      {order.isGift && (
        <div className="card p-5 space-y-2 border-burgundy/20 bg-burgundy/5">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5"><Gift size={15} className="text-burgundy" /> Commande cadeau</h2>
          {order.giftRecipientName && <p className="text-sm text-ink">Destinataire : <span className="font-medium">{order.giftRecipientName}</span></p>}
          {order.giftRecipientPhone && <p className="text-xs text-ink/55 flex items-center gap-1"><Phone size={11} /> {order.giftRecipientPhone}</p>}
          {order.giftWrap && <p className="text-xs text-ink/55">Emballage cadeau.</p>}
          {order.giftMessage && <p className="text-sm text-ink/70 italic mt-1">"{order.giftMessage}"</p>}
        </div>
      )}

      {/* Delivery info — only relevant for delivery orders; per-shop status
          already shown below via StatusChip covers the delivery state
          itself (picked_up/delivering/delivered...). */}
      {order.fulfillmentType === 'delivery' && (
        <div className="card p-5 space-y-2">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-1.5"><Truck size={15} className="text-ink/40" /> Livraison</h2>
          {(order.deliveryAddress || order.deliveryNeighborhood) && (
            <p className="text-sm text-ink">{[order.deliveryAddress, order.deliveryNeighborhood].filter(Boolean).join(', ')}</p>
          )}
          {(order.preferredDeliveryDate || order.preferredDeliverySlot) && (
            <p className="text-sm text-ink/70 flex flex-wrap items-center gap-1.5"><Clock size={13} className="text-ink/40" /> {order.urgentFee > 0 ? 'Livraison urgente : ' : 'Souhait, sans priorité : '}{formatDeliveryWish(order.preferredDeliveryDate, order.preferredDeliverySlot)}{order.urgentFee > 0 && <UrgentBadge />}</p>
          )}
          {isHqDelivery(order.deliveryAddress) && order.status !== 'cancelled' && <GpHandoverCode orderId={order.id} />}
          {order.deliveryNotes && <p className="text-sm text-ink/55 italic">"{order.deliveryNotes}"</p>}
          {order.deliveryLatitude !== null && order.status !== 'delivered' && order.status !== 'cancelled' && (
            <button type="button" onClick={() => setEditDelivery(true)} className="btn-outline"><Pencil size={15} aria-hidden="true" /> Modifier la livraison</button>
          )}
        </div>
      )}
      {editDelivery && (
        <DeliveryEditDialog orderId={order.id} orderNumber={order.orderNumber} firstName={order.customerName.split(' ')[0]} phone={order.customerPhone} urgent={order.urgentFee > 0}
          initial={{ date: order.preferredDeliveryDate ?? '', slot: order.preferredDeliverySlot ?? '', neighborhood: order.deliveryNeighborhood ?? '', address: order.deliveryAddress ?? '',
            notes: order.deliveryNotes ?? '', lat: order.deliveryLatitude, lng: order.deliveryLongitude }}
          onClose={() => setEditDelivery(false)} onSaved={() => void load()} />
      )}

      {/* Shops (order_shops) & items */}
      <div>
        <h2 className="text-sm font-semibold text-ink mb-3">Boutiques</h2>
        <div className="space-y-3">
          {order.shops.map((shop) => (
            <div key={shop.orderShopId} className="card p-4">
              <div className="flex items-center justify-between gap-3 mb-3">
                <button onClick={() => navigate(`/admin/boutiques/${shop.shopId}`)} className="flex items-center gap-1.5 text-sm font-semibold text-ink hover:text-burgundy">
                  <Store size={14} className="text-ink/40" /> {shop.shopName}
                </button>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-ink/5 text-ink/50">{shop.fulfillmentType === 'pickup' ? 'Retrait' : 'Livraison'}</span>
                  <StatusChip status={shop.status} />
                </div>
              </div>
              <div className="space-y-3">
                {shop.items.map((item) => (
                  <div key={item.id}>
                    <OrderItemCard item={item} showTotal={shop.items.length > 1} supplier={prices.byItem.get(item.id)} />
                    {canFix && order.status !== 'out_for_delivery' && !['delivered', 'picked_up', 'collected', 'cancelled'].includes(shop.status) && Object.keys(item.selectedOptions ?? {}).length > 0 && (
                      <button type="button" onClick={() => setFixItem(item)} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-burgundy"><Pencil size={15} aria-hidden="true" /> Changer la taille ou la couleur</button>
                    )}
                  </div>
                ))}
              </div>
              <div className="border-t border-line mt-3 pt-2 flex justify-between text-sm">
                <span className="text-ink/55">Sous-total boutique</span>
                <span className="font-semibold text-ink">{formatFCFA(shop.subtotal)}</span>
              </div>
              {canSellerCancel(shop.status) && (
                <button onClick={() => setCancelShop(shop.orderShopId)} className="btn-outline mt-3 w-full min-h-[44px] text-red-700">
                  <Ban size={16} /> Annuler la commande de cette boutique
                </button>
              )}
              {shop.canRestore && restoring?.id !== shop.orderShopId && (
                <button onClick={() => setRestoring({ id: shop.orderShopId, busy: false, error: '' })} className="btn-outline mt-3 w-full min-h-[44px]">
                  <RotateCcw size={16} /> Rétablir la commande
                </button>
              )}
              {shop.canRestore && restoring?.id === shop.orderShopId && (
                <div className="mt-3 space-y-3 rounded-lg bg-burgundy/5 p-3">
                  <p className="text-sm text-ink">La commande repart en préparation et le remboursement prévu est annulé. Le client est prévenu.</p>
                  <p className="text-sm font-medium text-burgundy">Ne le faites pas si vous avez déjà rendu l’argent vous-même.</p>
                  {restoring.error && <p role="alert" className="text-sm text-red-700">{restoring.error}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => void restore(shop.orderShopId)} disabled={restoring.busy} className="btn-primary min-h-[44px]">
                      {restoring.busy && <Loader2 size={15} className="animate-spin" />} Oui, rétablir
                    </button>
                    <button onClick={() => setRestoring(null)} disabled={restoring.busy} className="btn-outline min-h-[44px]">Non</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      {fixCustomer && <CustomerFixDialog orderId={order.id} initial={{ firstName: order.firstName, lastName: order.lastName, phone: order.customerPhone ?? '' }} onClose={() => setFixCustomer(false)} onSaved={() => void load()} />}
      {fixItem && <ItemFixDialog itemId={fixItem.id} productName={fixItem.productName} options={fixItem.selectedOptions} onClose={() => setFixItem(null)} onSaved={() => void load()} />}
      <OrderMoneySplit orderId={orderId} version={order} />
      {cancelShop && (
        <SellerCancelDialog
          byAdmin
          orderShopId={cancelShop}
          orderNumber={order.orderNumber}
          onClose={() => setCancelShop(null)}
          onUnavailable={() => setCancelShop(null)}
          onDone={() => { setCancelShop(null); void load(); }}
        />
      )}
    </div>
  );
}

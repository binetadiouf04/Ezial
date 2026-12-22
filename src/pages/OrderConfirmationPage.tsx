import { trackOnce } from '@/lib/tracking';
import { linesToTrackItems } from '@/lib/trackingItems';
import { useState, useEffect } from 'react';
import { useApp } from '@/store/AppContext';
import { ensureOrderDeliveryCode } from '@/lib/supabaseOrders';
import { CheckCircle2, Clock, AlertTriangle } from 'lucide-react';
import InvoiceCard from '@/components/InvoiceCard';
import OnlinePayment from '@/components/OnlinePayment';
import { DeliveryCodeCard } from '@/components/OrderParts';
import { paymentPhase } from '@/lib/orderPayment';
import IntlShipmentTracking from '@/components/international/IntlShipmentTracking';
import { useMyShipment } from '@/components/international/useMyShipment';

// Page affichée juste après la commande (et au retour de Max It), volontairement courte :
// « Commande validée » + numéro, le code de livraison, la facture (avec l'adresse de livraison).
// Tant qu'Orange Money n'a pas confirmé le paiement : le paiement et le récapitulatif seulement.
export default function OrderConfirmationPage({ orderId }: { orderId: string }) {
  const { orders, navigate, catalogProducts } = useApp();
  const order = orders.find((o) => o.id === orderId);
  const [deliveryCode, setDeliveryCode] = useState<string | null>(null);
  // Retrait GP : point de retrait et destination (null pour une commande locale).
  const shipment = useMyShipment(order?.supabaseOrderId);

  const awaitingOnlinePayment = !!order?.paymentRequired && order.paymentStatus !== 'paid';
  const cancelled = order?.orderStatus === 'cancelled';
  useEffect(() => {
    if (!order?.supabaseOrderId || awaitingOnlinePayment || cancelled) return;
    void ensureOrderDeliveryCode(order.supabaseOrderId).then(setDeliveryCode);
  }, [order?.supabaseOrderId, awaitingOnlinePayment, cancelled]);

  // ACHAT : seulement quand la base a confirmé le paiement (jamais sur la simple page de retour de Wave / Orange Money),
  // et une seule fois par commande et par appareil. value = articles ; la livraison part à part.
  useEffect(() => {
    if (!order || order.paymentStatus !== 'paid' || order.orderStatus === 'cancelled' || catalogProducts.length === 0) return;
    const shipping = Math.max(0, (order.delivery ?? 0) - (order.deliveryDiscount ?? 0)) + (order.urgentFee ?? 0);
    trackOnce(`purchase:${order.id}`, {
      type: 'purchase', transactionId: order.id, items: linesToTrackItems(order.items, catalogProducts), shipping, value: Math.max(0, order.total - shipping),
    });
  }, [order, catalogProducts]);

  if (!order) {
    return (
      <div className="container-pro py-20 text-center">
        <CheckCircle2 size={42} className="mx-auto text-burgundy" />
        <p className="mt-4 text-sm text-ink/60">Commande enregistrée.</p>
        <button onClick={() => navigate('/profil')} className="btn-outline mt-6">Mes commandes</button>
      </div>
    );
  }

  const phase = paymentPhase(order, Date.now());
  const hasDelivery = !shipment && order.shopFulfillments.some((f) => f.type === 'delivery');
  const confirmed = !awaitingOnlinePayment && !cancelled;

  const hero = cancelled
    ? { icon: <AlertTriangle size={30} className="text-burgundy" />, title: 'Commande annulée' }
    : phase === 'awaiting'
      ? { icon: <Clock size={30} className="text-burgundy" />, title: 'Dernière étape : le paiement' }
      : phase === 'verifying'
        ? { icon: <Clock size={30} className="text-burgundy" />, title: 'Vérification du paiement' }
        : { icon: <CheckCircle2 size={32} className="text-burgundy" />, title: 'Commande validée' };

  return (
    <div className="container-pro max-w-xl py-8">
      <header className="fade-in mb-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-burgundy/10">{hero.icon}</div>
        <h1 className="mt-3 font-display text-[1.75rem] font-semibold leading-tight text-ink">{hero.title}</h1>
        <p className="mt-1 text-sm text-ink/55">N° <span className="font-mono">{order.id}</span></p>
      </header>

      <div className="space-y-4">
        {order.paymentRequired && <OnlinePayment order={order} autoStart autoOpen />}

        {confirmed && hasDelivery && deliveryCode && <DeliveryCodeCard code={deliveryCode} />}

        {shipment && !cancelled && <IntlShipmentTracking shipment={shipment} showSteps={confirmed} />}

        <InvoiceCard order={order} draft={awaitingOnlinePayment || cancelled} showDelivery={confirmed && hasDelivery} />

        <div className="flex flex-col gap-3 pt-2 sm:flex-row">
          {confirmed && <button onClick={() => navigate(`/compte/commande/${order.id}`)} className="btn-primary flex-1">Suivre ma commande</button>}
          <button onClick={() => navigate('/')} className="btn-outline flex-1">Continuer mes achats</button>
        </div>
      </div>
    </div>
  );
}

import type { Order } from '@/store/AppContext';
import { detectInAppBrowser } from '@/lib/inAppBrowser';
import { canResumePayment } from '@/lib/orderPayment';
import CardPayment from './CardPayment';
import InAppPayRedirect from './InAppPayRedirect';
import OrangeMoneyPayment from './OrangeMoneyPayment';
import WavePayment from './WavePayment';

// Paiement en ligne d'une commande : l'écran du moyen choisi à la commande (Wave, Orange Money ou carte bancaire).
// Dans Instagram, Facebook… : Wave et Max It ne s'ouvrent pas, on passe par la page de paiement à ouvrir dans Safari ou Chrome.
export default function OnlinePayment(props: { order: Order; autoStart?: boolean; autoOpen?: boolean }) {
  if (props.order.payment === 'card') return <CardPayment {...props} />;
  const screen = props.order.payment === 'wave' ? <WavePayment {...props} /> : <OrangeMoneyPayment {...props} />;
  const inApp = typeof navigator !== 'undefined' && detectInAppBrowser(navigator.userAgent) !== null;
  return inApp && canResumePayment(props.order, Date.now()) ? <InAppPayRedirect order={props.order}>{screen}</InAppPayRedirect> : screen;
}

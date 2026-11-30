import type { Order } from '@/store/AppContext';
import CardPayment from './CardPayment';
import OrangeMoneyPayment from './OrangeMoneyPayment';
import WavePayment from './WavePayment';

// Paiement en ligne d'une commande : l'écran du moyen choisi à la commande (Wave, Orange Money ou carte bancaire).
export default function OnlinePayment(props: { order: Order; autoStart?: boolean; autoOpen?: boolean }) {
  if (props.order.payment === 'card') return <CardPayment {...props} />;
  return props.order.payment === 'wave' ? <WavePayment {...props} /> : <OrangeMoneyPayment {...props} />;
}

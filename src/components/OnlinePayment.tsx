import type { Order } from '@/store/AppContext';
import { canResumePayment } from '@/lib/orderPayment';
import CardPayment from './CardPayment';
import InAppPayHelp from './InAppPayHelp';
import OrangeMoneyPayment from './OrangeMoneyPayment';
import WavePayment from './WavePayment';

// Paiement en ligne d'une commande : l'écran du moyen choisi à la commande (Wave, Orange Money ou carte bancaire).
// Dans Instagram, Facebook… : même écran, plus un secours si l'application de paiement ne s'ouvre pas.
export default function OnlinePayment(props: { order: Order; autoStart?: boolean; autoOpen?: boolean }) {
  if (props.order.payment === 'card') return <CardPayment {...props} />;
  return (
    <>
      {props.order.payment === 'wave' ? <WavePayment {...props} /> : <OrangeMoneyPayment {...props} />}
      {canResumePayment(props.order, Date.now()) && <InAppPayHelp order={props.order} />}
    </>
  );
}

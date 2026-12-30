import { useMemo } from 'react';
import type { Order } from '@/store/AppContext';
import { shouldAutoOpenPayment } from '@/lib/inAppBrowser';
import { canResumePayment } from '@/lib/orderPayment';
import CardPayment from './CardPayment';
import InAppPayHelp from './InAppPayHelp';
import OrangeMoneyPayment from './OrangeMoneyPayment';
import WavePayment from './WavePayment';

// Paiement en ligne d'une commande : l'écran du moyen choisi à la commande (Wave, Orange Money ou carte bancaire).
// Dans Instagram, Facebook… : même écran, mais la cliente touche elle-même « Payer dans Wave » (jamais de départ automatique).
// Commande 122 (30 déc. 2026) : la page partait vers Wave avant d'avoir montré le secours, et la cliente ne revenait plus.
export default function OnlinePayment(props: { order: Order; autoStart?: boolean; autoOpen?: boolean }) {
  const autoOpen = useMemo(() => shouldAutoOpenPayment(props.autoOpen, navigator.userAgent), [props.autoOpen]);
  if (props.order.payment === 'card') return <CardPayment {...props} />;
  const pay = { ...props, autoOpen };
  return (
    <>
      {props.order.payment === 'wave' ? <WavePayment {...pay} /> : <OrangeMoneyPayment {...pay} />}
      {canResumePayment(props.order, Date.now()) && <InAppPayHelp order={props.order} />}
    </>
  );
}

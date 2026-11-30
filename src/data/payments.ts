export interface PaymentMethod {
  id: string;
  label: string;
  description: string;
}

// Canonical list & order of payment methods accepted by Ezial (prototype —
// all are simulated, no real payment is processed). Wave and Orange Money
// are the only two actually targeted for Ezial's market — PayPal was a
// placeholder "complementary option" never really intended for Dakar
// customers, so it's never offered as a real accepted method.
// IMPORTANT : ces identifiants sont envoyés tels quels à create_order() et
// doivent rester dans la liste acceptée par la base (contrainte
// orders_payment_method_check : 'wave', 'orange_money', 'paypal'). Un test
// (payments.test.mjs) le vérifie.
export const paymentMethods: PaymentMethod[] = [
  { id: 'wave', label: 'Wave', description: 'Paiement mobile' },
  { id: 'orange_money', label: 'Orange Money', description: 'Paiement mobile' },
];

// Carte bancaire (Visa / Mastercard) via la page de paiement sécurisée Bictorys. Proposée au checkout
// SEULEMENT quand la base le permet (card_payment_available : interrupteur Admin allumé et API Bictorys
// vérifiée) ; jamais dans la liste fixe ci-dessus. Accepté par create_order() depuis la migration
// paiement-carte-bictorys.sql.
export const cardPaymentMethod: PaymentMethod = { id: 'card', label: 'Carte bancaire', description: 'Visa, Mastercard' };

export const paymentLabels: Record<string, string> = [...paymentMethods, cardPaymentMethod].reduce(
  (acc, p) => ({ ...acc, [p.id]: p.label }),
  {} as Record<string, string>,
);

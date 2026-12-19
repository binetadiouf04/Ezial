import test from 'node:test';
import assert from 'node:assert/strict';
import { renderOutbox, OUTBOX_KINDS } from './outbox.ts';

const base = { orderNumber: 'EZI-261219-000081', url: 'https://www.ezial.net/compte/commande/EZI-261219-000081' };
const payloads: Record<string, Record<string, unknown>> = {
  order_confirmed: {
    ...base, firstName: 'Bineta', createdAt: '2026-12-19T14:20:00Z', trackerKind: 'delivery', subtotal: 44000, promoCode: 'BIENVENUE', promoDiscount: 4400, delivery: 1500, total: 41100,
    items: [{ shop: 'Kimo.Taar', name: 'Cape menteau', options: 'Taille : M', qty: '1', price: 15000 }, { shop: 'Secret Botanique', name: 'Gamme Gluta Glow', qty: '2', price: 16000 }],
    payment: { label: 'Orange Money', logo: 'orange-money' }, delivery_: { name: 'Bineta Diouf', addressRaw: 'Rue 1, HLM 5, Dakar, Sénégal', phone: '+221 77 000 00 00', mode: 'Livraison à domicile' },
  },
  order_delivered: { ...base },
  order_cancelled: { ...base, paragraphs: ['La boutique Kimo.Taar ne peut pas honorer votre commande.'] },
  refund_done: { ...base, amount: 41100, method: 'Orange Money' },
  intl_shipped: { ...base, destination: 'Paris (France)', delay: '3 à 7 jours' },
  intl_arrival: { ...base, city: 'Paris', address: '12 rue de l’Exemple, 75010 Paris', phone: '+33 6 12 34 56 78', note: 'Appelez avant de passer.' },
};

test('les 6 e-mails se composent, sans mention RCCM / NINEA / adresse de l’entreprise', () => {
  for (const kind of OUTBOX_KINDS) {
    const r = renderOutbox(kind, payloads[kind]);
    assert.ok(r.subject.length > 0, kind);
    assert.ok(r.html.includes('contact@ezial.net'), kind);
    for (const secret of ['RCCM', 'NINEA', '013246576', '40238', 'villa n°', 'Sicap']) {
      assert.ok(!r.html.includes(secret) && !r.text.includes(secret), `${kind} : ${secret}`);
    }
  }
});

test('la confirmation garde le lien vers la facture et le suivi GP', () => {
  const r = renderOutbox('order_confirmed', payloads.order_confirmed);
  assert.match(r.html, /Voir ma facture/);
  const gp = renderOutbox('order_confirmed', { ...payloads.order_confirmed, trackerKind: 'gp', delivery_: { name: 'Awa', addressRaw: '', mode: 'Retrait à Paris (France)' } });
  assert.match(gp.html, /Expédiée/);
  const none = renderOutbox('order_confirmed', { ...payloads.order_confirmed, trackerKind: 'none' });
  assert.doesNotMatch(none.html, /En préparation/);
});

test('type inconnu : erreur claire', () => {
  assert.throws(() => renderOutbox('autre', {}), /inconnu/);
});

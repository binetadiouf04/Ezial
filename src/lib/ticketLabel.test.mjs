import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ticketLabelData, ticketQrPayload, phaseLabel, paymentStatusLabel, nextGpStep, gpStatusLabel, gpIncidentLabel, itemOptionsText, kindLabel, postForwardingTitle, postForwardingAddress, arrivalPickupTitle, ARRIVAL_PENDING_TEXT } from './ticketLabel.ts';
import { shippingLabelSvg } from '../shared/shippingLabel.js';

const shop = (name, extra = {}) => ({
  orderShopId: `os-${name}`, shopId: `s-${name}`, name, phone: null, address: null, neighborhood: null,
  status: 'ready', fulfillment: 'delivery', scheduledDate: null, scheduledWindow: null, items: [], ...extra,
});

const base = (over = {}) => ({
  orderId: 'o1', orderNumber: 'EZ-2026-0042', parcelCode: 'EZ-2026-0042', createdAt: '2026-12-01T10:00:00Z', kind: 'standard', fulfillment: 'delivery',
  paymentStatus: 'paid', paymentRequired: true, paymentMethod: 'wave', orderStatus: 'confirmed', phase: 'to_prepare', lateOrIncident: false,
  recipient: { name: 'Awa Ndiaye', phone: '+221 77 123 45 67', neighborhood: 'Ouakam', address: 'Cité Avion, villa 12', notes: 'Appeler avant', date: null, slot: null },
  shops: [shop('Boutique Awa')], suppliers: [], delivery: null, gp: null, ...over,
});

const gpTicket = (gpOver = {}, over = {}) => base({
  kind: 'gp', parcelCode: 'GP-PAR-0007',
  gp: {
    status: 'collecting', incident: null, statusAt: null, parcelCode: 'GP-PAR-0007', country: 'France', countryCode: 'FR', city: 'Paris', partner: 'GP Diallo',
    pickupPoint: { name: 'Relais Château-Rouge', address: '12 rue Poulet', postalCode: '75018', phone: '+33 6 12 34 56 78', whatsapp: null, hours: null, instructions: null, latitude: null, longitude: null, mapsUrl: null },
    batch: null, history: [], ...gpOver,
  },
  ...over,
});

const measure = (t, size, bold) => String(t).length * size * (bold ? 0.6 : 0.52);

test('livraison Dakar : quartier en évidence, adresse, consigne, un seul colis', () => {
  const d = ticketLabelData(base());
  assert.equal(d.kind, 'standard');
  assert.equal(d.destination, 'Dakar · Ouakam');
  assert.equal(d.parcelIndex, 1);
  assert.equal(d.parcelCount, 1);
  assert.equal(d.recipientName, 'Awa Ndiaye');
  assert.equal(d.recipientPhone, '+221 77 123 45 67');
  assert.equal(d.address, 'Cité Avion, villa 12');
  assert.equal(d.landmark, null);
  assert.equal(d.instructions, 'Appeler avant');
  assert.equal(d.parcelCode, 'EZ-2026-0042');
  assert.equal(d.orderNumber, 'EZ-2026-0042');
  assert.equal(d.shopName, 'Boutique Awa');
  assert.equal(d.pickupName, undefined);
});

test('expédition GP : ville et pays, point de retrait, contact GP', () => {
  const d = ticketLabelData(gpTicket());
  assert.equal(d.kind, 'gp');
  assert.equal(d.destination, 'Paris · France');
  assert.equal(d.pickupName, 'Relais Château-Rouge');
  assert.equal(d.pickupAddress, '12 rue Poulet 75018');
  assert.equal(d.gpContact, 'GP Diallo · +33 6 12 34 56 78');
  assert.equal(d.parcelCode, 'GP-PAR-0007');
  assert.equal(d.address, undefined);
  assert.equal(d.instructions, undefined);
});

test('champs absents : valeurs nulles, destination par défaut, jamais de « undefined »', () => {
  const d = ticketLabelData(base({ recipient: { name: '', phone: null, neighborhood: null, address: null, notes: null, date: null, slot: null }, shops: [] }));
  assert.equal(d.destination, 'Dakar');
  assert.equal(d.recipientPhone, null);
  assert.equal(d.address, null);
  assert.equal(d.instructions, null);
  assert.equal(d.shopName, null);
  const g = ticketLabelData(gpTicket({ city: null, country: null, partner: null, pickupPoint: null }));
  assert.equal(g.destination, 'Destination à compléter');
  assert.equal(g.pickupName, null);
  assert.equal(g.pickupAddress, null);
  assert.equal(g.gpContact, null);
  const noGp = ticketLabelData(base({ kind: 'gp', gp: null }));
  assert.equal(noGp.kind, 'gp');
  assert.equal(noGp.destination, 'Destination à compléter');
  const svg = shippingLabelSvg(g, null, measure);
  assert.ok(!svg.includes('undefined') && !svg.includes('null'));
  const onlyPostal = ticketLabelData(gpTicket({ partner: null, pickupPoint: { ...gpTicket().gp.pickupPoint, address: null, phone: '' } }));
  assert.equal(onlyPostal.pickupAddress, '75018');
  assert.equal(onlyPostal.gpContact, null);
});

test('plusieurs boutiques : noms joints, sans doublon', () => {
  const d = ticketLabelData(base({ shops: [shop('Boutique Awa'), shop('Ezial Boutique'), shop('Boutique Awa', { orderShopId: 'x' })] }));
  assert.equal(d.shopName, 'Boutique Awa, Ezial Boutique');
});

test('accents et espaces conservés, échappés dans le SVG', () => {
  const d = ticketLabelData(base({ recipient: { name: '  Aïssatou   Sène ', phone: null, neighborhood: 'Médina', address: 'Rue 6 × Blaise-Diagne & co', notes: null, date: null, slot: null } }));
  assert.equal(d.recipientName, 'Aïssatou Sène');
  assert.equal(d.destination, 'Dakar · Médina');
  const svg = shippingLabelSvg(d, null, measure);
  assert.ok(svg.includes('Aïssatou Sène'));
  assert.ok(svg.includes('Rue 6 × Blaise-Diagne &amp; co'));
  assert.ok(svg.includes('COLIS  1 / 1'));
});

test('QR : un vrai lien vers le suivi de la commande, déterministe, jamais de coordonnées ni de code de remise', () => {
  const t = gpTicket();
  assert.equal(ticketQrPayload(t), 'https://www.ezial.net/suivi/EZ-2026-0042');
  assert.equal(ticketQrPayload(t), ticketQrPayload(gpTicket()));
  assert.ok(!ticketQrPayload(t).includes('+33') && !ticketQrPayload(t).includes('Awa'));
  assert.equal(new URL(ticketQrPayload({ orderNumber: ' EZI-261226-000086 ' })).pathname, '/suivi/EZI-261226-000086');
  assert.equal(ticketQrPayload({ orderNumber: '' }), 'https://www.ezial.net/profil', 'sans numéro : jamais un lien cassé');
  // La page visée existe bien dans l'application, et n'affiche plus un simple « introuvable » à une personne non connectée.
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.ok(app.includes("clean.startsWith('/suivi/')"));
  for (const page of ['OrderTrackingPage', 'OrderDetailPage']) {
    assert.ok(readFileSync(new URL(`../pages/${page}.tsx`, import.meta.url), 'utf8').includes('<OrderAccessNotice orderId={orderId} />'), page);
  }
  assert.deepEqual(ticketLabelData(t), ticketLabelData(gpTicket()));
  const keys = Object.keys(ticketLabelData(t)).join(',');
  assert.ok(!/code|secret|otp/i.test(keys.replace('parcelCode', '')));
});

test('libellés : phases, mode, paiement, étapes GP', () => {
  assert.equal(phaseLabel('to_prepare', 'standard'), 'À préparer');
  assert.equal(phaseLabel('in_delivery', 'standard'), 'En livraison');
  assert.equal(phaseLabel('in_delivery', 'gp'), 'En expédition');
  assert.equal(phaseLabel('awaiting_payment', 'gp'), 'Paiement en attente');
  assert.equal(kindLabel('gp'), 'Expédition GP');
  assert.equal(kindLabel('standard'), 'Livraison Dakar');
  assert.equal(paymentStatusLabel('paid', true), 'Payé');
  assert.equal(paymentStatusLabel('pending', true), 'Paiement en ligne en attente');
  assert.equal(paymentStatusLabel('pending', false), 'Paiement à la livraison');
  assert.equal(nextGpStep('collecting').key, 'handed_over');
  assert.equal(nextGpStep('available').label, 'Récupéré par la cliente');
  assert.equal(nextGpStep('picked_up'), null);
  assert.equal(nextGpStep('inconnu'), null);
  assert.equal(gpStatusLabel('in_transit'), 'En transit');
  assert.equal(gpIncidentLabel('customs'), 'Douane');
  assert.equal(gpIncidentLabel(null), null);
  assert.equal(gpIncidentLabel('resolved'), 'Incident levé');
  assert.equal(itemOptionsText({ Taille: 'M', Couleur: 'Noir', Vide: '' }), 'Taille : M · Couleur : Noir');
  assert.equal(itemOptionsText(null), '');
});

test('envoi La Poste : titre et adresse postale à la place du point de retrait, destination inchangée', () => {
  const post = { address: ' 3  rue des Lilas ', postalCode: '44000', city: 'Nantes', fromCity: 'Paris' };
  const d = ticketLabelData({ ...gpTicket({ pickupPoint: null }), postForwarding: post });
  assert.equal(d.kind, 'gp');
  assert.equal(d.destination, 'Paris · France');
  assert.equal(d.pickupName, 'Envoi La Poste depuis Paris');
  assert.equal(d.pickupAddress, '3 rue des Lilas, 44000 Nantes');
  assert.equal(d.gpContact, 'GP Diallo');
  // Un point de retrait éventuel n'apparaît jamais sur l'étiquette d'un envoi par la Poste.
  const withPoint = ticketLabelData({ ...gpTicket(), postForwarding: post });
  assert.equal(withPoint.pickupName, 'Envoi La Poste depuis Paris');
  assert.ok(!JSON.stringify(withPoint).includes('Château-Rouge'));
  // Ville de départ absente : ville de la commande ; adresse partielle sans « undefined ».
  const partial = ticketLabelData({ ...gpTicket({ pickupPoint: null }), postForwarding: { address: '', postalCode: '75011', city: null, fromCity: null } });
  assert.equal(partial.pickupName, 'Envoi La Poste depuis Paris');
  assert.equal(partial.pickupAddress, '75011');
  const svg = shippingLabelSvg(d, null, measure);
  assert.ok(svg.includes('Envoi La Poste depuis Paris') && svg.includes('44000 Nantes'));
  assert.ok(!svg.includes('undefined') && !svg.includes('null'));
  // Sans envoi par la Poste (null) : étiquette du point de retrait, inchangée.
  assert.deepEqual(ticketLabelData({ ...gpTicket(), postForwarding: null }), ticketLabelData(gpTicket()));
  assert.equal(postForwardingTitle(null, null), 'Envoi La Poste');
  assert.equal(postForwardingAddress(null), null);
});

test('retrait annoncé à l’arrivée : « Retrait à Paris », adresse d’arrivée ou « Adresse communiquée à l’arrivée »', () => {
  // Avant l'arrivée : pas de point de retrait, adresse annoncée.
  const pending = ticketLabelData({ ...gpTicket({ pickupPoint: null }), pickupOnArrival: true, arrival: null });
  assert.equal(pending.kind, 'gp');
  assert.equal(pending.destination, 'Paris · France');
  assert.equal(pending.pickupName, 'Retrait à Paris');
  assert.equal(pending.pickupAddress, ARRIVAL_PENDING_TEXT);
  assert.equal(pending.pickupAddress, 'Adresse communiquée à l’arrivée');
  assert.equal(pending.gpContact, 'GP Diallo');
  // Après l'arrivée : adresse et numéro saisis par l'équipe, prioritaires sur un éventuel point.
  const arrived = ticketLabelData({ ...gpTicket(), pickupOnArrival: true, arrival: { address: ' 10  rue de Test, 75010 Paris ', phone: '+33 6 00 00 00 00', note: 'Sonner chez Diallo' } });
  assert.equal(arrived.pickupName, 'Retrait à Paris');
  assert.equal(arrived.pickupAddress, '10 rue de Test, 75010 Paris');
  assert.equal(arrived.gpContact, 'GP Diallo · +33 6 00 00 00 00');
  assert.ok(!JSON.stringify(arrived).includes('Château-Rouge'));
  // Adresse d'arrivée connue même si la ville n'est plus marquée « retrait annoncé ».
  const arrivedOnly = ticketLabelData({ ...gpTicket({ pickupPoint: null, partner: null }), arrival: { address: '3 rue X', phone: null, note: null } });
  assert.equal(arrivedOnly.pickupAddress, '3 rue X');
  assert.equal(arrivedOnly.gpContact, null);
  // Adresse vide : traitée comme inconnue.
  const blank = ticketLabelData({ ...gpTicket({ pickupPoint: null }), pickupOnArrival: true, arrival: { address: '  ', phone: '+33 6', note: null } });
  assert.equal(blank.pickupAddress, ARRIVAL_PENDING_TEXT);
  assert.equal(blank.gpContact, 'GP Diallo');
  // L'envoi par la Poste garde son étiquette ; un ticket sans ces informations reste inchangé.
  const post = ticketLabelData({ ...gpTicket({ pickupPoint: null }), postForwarding: { address: '', postalCode: '', city: 'Marseille', fromCity: 'Paris' }, pickupOnArrival: true });
  assert.equal(post.pickupName, 'Envoi La Poste depuis Paris');
  assert.equal(post.pickupAddress, 'Marseille');
  assert.deepEqual(ticketLabelData({ ...gpTicket(), pickupOnArrival: false, arrival: null }), ticketLabelData(gpTicket()));
  assert.equal(arrivalPickupTitle(null), 'Retrait à l’arrivée');
  const svg = shippingLabelSvg(pending, null, measure);
  assert.ok(svg.includes('Retrait à Paris') && !svg.includes('undefined') && !svg.includes('null'));
});

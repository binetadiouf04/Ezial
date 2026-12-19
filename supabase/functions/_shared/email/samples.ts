// Jeu d'exemples de tous les e-mails du système de design (aperçus et envois d'essai ; aucune donnée de production).
import { buildOrderConfirmation, type OrderMailData } from './orderConfirmation.ts';
import * as t from './templates.ts';
import type { Asset } from './design.ts';

export interface Sample { key: string; label: string; subject: string; html: string; text: string }

export function buildSamples(asset: Asset, opts: { paymentAsset?: Asset; photo?: (n: 1 | 2 | 3) => string | undefined; social?: { instagram?: string; tiktok?: string } } = {}): Sample[] {
  const c = { asset, social: opts.social };
  const no = 'EZI-261219-000081';
  const url = `https://www.ezial.net/compte/commande/${no}`;
  const order: OrderMailData = {
    firstName: 'Bineta', orderNumber: no, orderUrl: url, invoiceUrl: url, createdAt: new Date('2026-12-19T14:20:00Z'), step: 0,
    items: [
      { shop: 'Kimo.Taar', name: 'Cape menteau', options: 'Taille : M', qty: '1', price: 15000, imageUrl: opts.photo?.(1) },
      { shop: 'Kimo.Taar', name: 'Longsleeve oversize', options: 'Taille : L · Couleur : Noir', qty: '1', price: 13000, imageUrl: opts.photo?.(2) },
      { shop: 'Secret Botanique', name: 'Gamme Gluta Glow', qty: '2', price: 16000, imageUrl: opts.photo?.(3) },
    ],
    subtotal: 44000, promoCode: 'BIENVENUE', promoDiscount: 4400, delivery: 1500, total: 41100,
    payment: { label: 'Orange Money', logo: 'orange-money' },
    delivery_: { name: 'Bineta Diouf', addressRaw: 'Marché HLM 5, Rue HLM-173, HLM 5, Commune de HLM, Arrondissement de Grand Dakar, Dakar, Région de Dakar, 13500, Sénégal', phone: '+221 77 000 00 00', mode: 'Livraison à domicile', eta: '4 à 48 h' },
  };
  const list: [string, string, { subject: string; html: string; text: string }][] = [
    ['welcome', 'Bienvenue', t.welcome(c, 'Bineta')],
    ['confirmation', 'Confirmation de commande et facture', buildOrderConfirmation(order, asset, { paymentAsset: opts.paymentAsset, social: opts.social })],
    ['paiement', 'Paiement reçu', t.paymentReceived(c, { orderNumber: no, amount: 41100, method: 'Orange Money', date: new Date('2026-12-19T14:20:00Z'), url })],
    ['preparation', 'Commande en préparation', t.preparing(c, { orderNumber: no, url })],
    ['livraison', 'Commande en livraison', t.outForDelivery(c, { orderNumber: no, url, address: 'Marché HLM 5, Rue HLM-173, Dakar, Sénégal', eta: '4 à 48 h' })],
    ['livree', 'Commande livrée', t.delivered(c, { orderNumber: no, url })],
    ['annulation', 'Commande annulée', t.cancelled(c, { orderNumber: no, url })],
    ['remboursement', 'Remboursement', t.refunded(c, { orderNumber: no, amount: 41100, method: 'Orange Money', url })],
    ['vendeuse', 'Compte vendeur confirmé', t.sellerWelcome(c, 'Fatou')],
    ['gp-expedie', 'Colis GP expédié', t.gpShipped(c, { orderNumber: 'EZI-261219-000082', url: 'https://www.ezial.net/compte/commande/EZI-261219-000082', destination: 'Paris (France)', delay: '3 à 7 jours' })],
    ['gp-arrive', 'Colis GP arrivé', t.gpArrived(c, { orderNumber: 'EZI-261219-000082', url: 'https://www.ezial.net/compte/commande/EZI-261219-000082', city: 'Paris', address: '12 rue de l’Exemple, 75010 Paris', phone: '+33 6 12 34 56 78', note: 'Appelez avant de passer.' })],
  ];
  return list.map(([key, label, r]) => ({ key, label, ...r }));
}

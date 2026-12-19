// Rend un e-mail de la file public.email_outbox à partir de sa charge utile (payload) : design validé le 19 déc. 2026.
// Une seule porte d'entrée pour la fonction email-dispatch ; les données viennent de la base (déclencheurs SQL), jamais du client.
import { buildOrderConfirmation, type OrderMailData } from './orderConfirmation.ts';
import * as t from './templates.ts';

const SITE = 'https://www.ezial.net';
const SOCIAL = { instagram: 'https://www.instagram.com/ezialmarket/', tiktok: 'https://www.tiktok.com/@ezial_marketplace' };
const asset = (f: string) => `${SITE}/email/${f}`;
const paymentAsset = (f: string) => `${SITE}/paiement/${f}`;

type P = Record<string, unknown>;
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : v == null ? d : String(v));
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0) || 0);

export const OUTBOX_KINDS = ['order_confirmed', 'order_delivered', 'order_cancelled', 'refund_done', 'intl_shipped', 'intl_arrival'] as const;

export function renderOutbox(kind: string, p: P): { subject: string; html: string; text: string } {
  const c = { asset, social: SOCIAL };
  const orderNumber = str(p.orderNumber);
  const url = str(p.url, `${SITE}/compte/commande/${orderNumber}`);
  switch (kind) {
    case 'order_confirmed': {
      const items = Array.isArray(p.items) ? (p.items as P[]) : [];
      const d = p.delivery_ as P | null | undefined;
      const data: OrderMailData = {
        firstName: str(p.firstName, 'cliente'), orderNumber, orderUrl: url, invoiceUrl: str(p.invoiceUrl, url), createdAt: new Date(str(p.createdAt)), step: 0,
        trackerKind: (['delivery', 'gp', 'none'].includes(str(p.trackerKind)) ? str(p.trackerKind) : 'delivery') as 'delivery' | 'gp' | 'none',
        items: items.map((i) => ({ shop: str(i.shop), name: str(i.name), options: str(i.options) || undefined, qty: str(i.qty, '1'), price: num(i.price), imageUrl: str(i.imageUrl) || undefined })),
        subtotal: num(p.subtotal), discount: num(p.discount), promoCode: str(p.promoCode) || undefined, promoDiscount: num(p.promoDiscount),
        delivery: num(p.delivery), deliveryOffered: Boolean(p.deliveryOffered), urgentFee: num(p.urgentFee), giftWrapFee: num(p.giftWrapFee), total: num(p.total),
        payment: { label: str((p.payment as P | undefined)?.label), logo: ((p.payment as P | undefined)?.logo as 'wave' | 'orange-money' | undefined) || undefined },
        delivery_: d ? { name: str(d.name), addressRaw: str(d.addressRaw), phone: str(d.phone) || undefined, note: str(d.note) || undefined, mode: str(d.mode) || undefined, eta: str(d.eta) || undefined } : null,
      };
      return buildOrderConfirmation(data, asset, { paymentAsset, social: SOCIAL });
    }
    case 'order_delivered':
      return t.delivered(c, { orderNumber, url });
    case 'order_cancelled':
      return t.cancelled(c, { orderNumber, url, reason: str(p.reason) || undefined, paragraphs: Array.isArray(p.paragraphs) ? (p.paragraphs as unknown[]).map((x) => str(x)) : undefined, title: str(p.title) || undefined, subject: str(p.subject) || undefined });
    case 'refund_done':
      return t.refunded(c, { orderNumber, amount: num(p.amount), method: str(p.method, 'votre compte'), url });
    case 'intl_shipped':
      return t.gpShipped(c, { orderNumber, url, destination: str(p.destination), delay: str(p.delay) || undefined });
    case 'intl_arrival':
      return t.gpArrived(c, { orderNumber, url, city: str(p.city), address: str(p.address), phone: str(p.phone) || undefined, note: str(p.note) || undefined, extra: str(p.extra) || undefined });
    default:
      throw new Error(`Type d'e-mail inconnu : ${kind}`);
  }
}

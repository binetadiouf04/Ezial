// E-mail « Confirmation de commande » (paiement reçu) : modèle de référence du système de design.
// Les données viennent de la commande déjà enregistrée ; une section sans donnée n'est pas affichée.
import {
  C, SANS, SERIF, amounts, button, dateFr, esc, fcfa, infoBlock, renderEmail, rule, shopGroup, spacer, tracker,
  type Asset, type Line, type TrackerStep,
} from './design.ts';

export interface OrderMailItem { shop: string; name: string; options?: string; qty: string; price: number; imageUrl?: string }
export interface OrderMailData {
  firstName: string;
  orderNumber: string;
  orderUrl: string;
  invoiceUrl?: string;
  createdAt: Date;
  /** 0 confirmée · 1 en préparation · 2 en livraison · 3 livrée. */
  step: number;
  /** Suivi : livraison à domicile (défaut), colis GP, ou aucun (retrait en boutique). */
  trackerKind?: 'delivery' | 'gp' | 'none';
  items: OrderMailItem[];
  subtotal: number;
  /** Réduction sur les produits (promotions de boutique), 0 si aucune. */
  discount?: number;
  promoCode?: string;
  promoDiscount?: number;
  /** Frais de livraison déjà réduits ; 0 avec offered = « Offerte ». */
  delivery: number;
  deliveryOffered?: boolean;
  urgentFee?: number;
  giftWrapFee?: number;
  total: number;
  payment: { label: string; logo?: 'wave' | 'orange-money' | 'visa' | 'mastercard' };
  delivery_: { name: string; addressRaw: string; phone?: string; note?: string; mode?: string; eta?: string } | null;
}

const STEPS: TrackerStep[] = [
  { label: 'Confirmée', icon: 'confirmee' },
  { label: 'En préparation', icon: 'preparation' },
  { label: 'En livraison', icon: 'livraison' },
  { label: 'Livrée', icon: 'livree' },
];

/** Adresse lisible, pour l'AFFICHAGE seulement (l'adresse enregistrée n'est jamais modifiée) : sans doublons, sans découpage administratif. */
export function simplifyAddress(raw: string): { street: string; city: string } {
  const parts = String(raw ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const p of parts) {
    const k = p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (seen.has(k)) continue;
    seen.add(k);
    if (/^(commune|arrondissement|departement|region|prefecture|quartier)\b/.test(k)) continue;
    if (/^\d{4,6}$/.test(k)) continue; // code postal
    if (k === 'senegal' || k === 'dakar') continue;
    kept.push(p);
  }
  // Rue : les deux premiers éléments utiles (lieu-dit + rue) ; le reste est de la géographie répétée.
  const street = kept.slice(0, 2).join(', ');
  return { street, city: 'Dakar, Sénégal' };
}

const GP_STEPS: TrackerStep[] = [
  { label: 'Confirmée', icon: 'confirmee' },
  { label: 'Expédiée', icon: 'livraison' },
  { label: 'Arrivée', icon: 'livree' },
  { label: 'Récupérée', icon: 'preparation' },
];

const PAY_LOGO: Record<string, string> = { wave: 'wave.png', 'orange-money': 'orange-money.png', visa: 'visa.png', mastercard: 'mastercard.png' };

export function buildOrderConfirmation(d: OrderMailData, asset: Asset, opts: { forceDark?: boolean; paymentAsset?: Asset; social?: { instagram?: string; tiktok?: string } } = {}): { subject: string; html: string; text: string } {
  const subject = `Commande ${d.orderNumber} confirmée`;
  const groups = new Map<string, Line[]>();
  for (const it of d.items) {
    const l = groups.get(it.shop) ?? [];
    l.push({ name: it.name, options: it.options, qty: it.qty, price: it.price, imageUrl: it.imageUrl });
    groups.set(it.shop, l);
  }
  const itemsHtml = [...groups.entries()].map(([shop, lines]) => shopGroup(shop, lines)).join(spacer(18));

  const rows = [{ label: 'Sous-total', value: fcfa(d.subtotal) }] as { label: string; value: string; strong?: boolean }[];
  if ((d.discount ?? 0) > 0) rows.push({ label: 'Réduction', value: `−&nbsp;${fcfa(d.discount!)}` });
  if ((d.promoDiscount ?? 0) > 0) rows.push({ label: d.promoCode ? `Code promo ${d.promoCode}` : 'Code promo', value: `−&nbsp;${fcfa(d.promoDiscount!)}` });
  rows.push({ label: 'Livraison', value: d.deliveryOffered && d.delivery === 0 ? 'Offerte' : fcfa(d.delivery) });
  if ((d.urgentFee ?? 0) > 0) rows.push({ label: 'Livraison urgente', value: fcfa(d.urgentFee!) });
  if ((d.giftWrapFee ?? 0) > 0) rows.push({ label: 'Emballage cadeau', value: fcfa(d.giftWrapFee!) });
  rows.push({ label: 'Total payé', value: fcfa(d.total), strong: true });

  let deliveryHtml = '';
  if (d.delivery_) {
    const a = d.delivery_.addressRaw ? simplifyAddress(d.delivery_.addressRaw) : null;
    const lines = [d.delivery_.name, a?.street ?? '', a?.city ?? '', d.delivery_.phone ? `Tél. ${d.delivery_.phone}` : '', d.delivery_.note ? `Indication : ${d.delivery_.note}` : '', d.delivery_.eta ? `Délai estimé : ${d.delivery_.eta}` : ''].filter(Boolean);
    deliveryHtml = infoBlock('lieu', d.delivery_.mode || 'Livraison', lines, asset);
  }

  const pa = opts.paymentAsset ?? asset;
  const paymentHtml = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td class="em-mut" style="font-family:${SANS};font-size:14px;line-height:24px;color:${C.muted}">Paiement</td>
<td align="right" style="font-family:${SANS};font-size:14px;line-height:24px;color:${C.ink}" class="em-tx">${d.payment.logo ? `<img src="${pa(PAY_LOGO[d.payment.logo])}" height="20" alt="" style="display:inline-block;vertical-align:middle;height:20px;width:auto;margin-right:8px;border-radius:3px">` : ''}<span style="vertical-align:middle">${esc(d.payment.label)}</span></td></tr></table>`;

  const invoiceHtml = `<p class="em-mut" style="margin:0;font-family:${SANS};font-size:11px;line-height:17px;color:${C.muted}">Facture n° ${esc(d.orderNumber)} · ${esc(dateFr(d.createdAt))}${d.invoiceUrl ? `<br><a href="${esc(d.invoiceUrl)}" class="em-acc" style="color:${C.bordeaux};text-decoration:underline">Voir ma facture</a>` : ''}</p>`;

  const body = `
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" style="padding:20px 0 0"><img class="em-light" src="${asset('ic-valider-bordeaux.png')}" width="34" height="34" alt="" style="display:inline-block;width:34px;height:34px"><img class="em-dark" src="${asset('ic-valider-creme.png')}" width="34" height="34" alt="" style="width:34px;height:34px"></td></tr>
<tr><td align="center" class="em-tx em-title" style="padding:16px 0 0;font-family:${SERIF};font-size:28px;line-height:36px;font-weight:700;color:${C.ink}">Merci pour votre commande, ${esc(d.firstName)}&nbsp;!</td></tr>
<tr><td align="center" class="em-mut" style="padding:12px 8px 0;font-family:${SANS};font-size:15px;line-height:23px;color:${C.muted}">Votre commande est confirmée. Nous vous tiendrons au courant à chaque étape, jusqu’à sa livraison.</td></tr>
<tr><td align="center" class="em-mut" style="padding:14px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.muted}">Commande n°&nbsp;${esc(d.orderNumber)} · ${esc(dateFr(d.createdAt))}</td></tr>
<tr><td style="padding:26px 0 0">${button('Suivre ma commande', d.orderUrl)}</td></tr>
${d.trackerKind === 'none' ? '' : `<tr><td style="padding:34px 0 0">${tracker(d.trackerKind === 'gp' ? GP_STEPS : STEPS, d.step, asset)}</td></tr>`}
<tr><td style="padding:36px 0 0">${rule()}</td></tr>
<tr><td style="padding:26px 0 0">${itemsHtml}</td></tr>
<tr><td style="padding:22px 0 0">${amounts(rows)}</td></tr>
${deliveryHtml ? `<tr><td style="padding:30px 0 0">${rule()}</td></tr><tr><td style="padding:24px 0 0">${deliveryHtml}</td></tr>` : ''}
<tr><td style="padding:24px 0 0">${rule()}</td></tr>
<tr><td style="padding:16px 0 0">${paymentHtml}</td></tr>
<tr><td style="padding:26px 0 0">${invoiceHtml}</td></tr>
</table>`;

  const html = renderEmail({ title: subject, preheader: `Commande ${d.orderNumber} confirmée · ${fcfa(d.total)}`, body, asset, forceDark: opts.forceDark, social: opts.social });

  const a = d.delivery_?.addressRaw ? simplifyAddress(d.delivery_.addressRaw) : null;
  const text = [
    `Merci pour votre commande, ${d.firstName} !`,
    'Votre commande est confirmée. Nous vous tiendrons au courant à chaque étape, jusqu’à sa livraison.',
    `Commande n° ${d.orderNumber} · ${dateFr(d.createdAt)}`,
    `Suivre ma commande : ${d.orderUrl}`,
    '',
    ...d.items.map((i) => `- ${i.name}${i.options ? ` (${i.options})` : ''} × ${i.qty} · ${i.shop} : ${fcfa(i.price)}`),
    '',
    ...rows.map((r) => `${r.label} : ${r.value.replace(/&nbsp;/g, ' ')}`),
    '',
    d.delivery_ ? `${d.delivery_.mode || 'Livraison'} : ${[d.delivery_.name, a?.street, a?.city].filter(Boolean).join(', ')}${d.delivery_.phone ? `, tél. ${d.delivery_.phone}` : ''}` : '',
    `Paiement : ${d.payment.label}`,
    '',
    `Facture n° ${d.orderNumber} · ${dateFr(d.createdAt)}${d.invoiceUrl ? ` : ${d.invoiceUrl}` : ''}`,
    '',
    'Besoin d’aide ? contact@ezial.net',
    `© ${d.createdAt.getFullYear()} Ezial · www.ezial.net`,
  ].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
  return { subject, html, text };
}

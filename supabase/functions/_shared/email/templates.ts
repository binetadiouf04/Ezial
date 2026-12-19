// E-mails transactionnels Ezial autres que la confirmation de commande : un même gabarit (buildMessage), un contenu court par cas.
// Chaque cas ne montre que ce qui est utile ; aucune section sans donnée. Voir design.ts pour les briques.
import { C, SANS, SERIF, button, dateFr, esc, fcfa, infoBlock, renderEmail, rule, tracker, type Asset, type TrackerStep } from './design.ts';

export interface Detail { label: string; value: string }
export interface MessageOpts {
  subject: string;
  preheader: string;
  title: string;
  paragraphs: string[];
  /** Petite ligne grise sous le texte (numéro de commande, date…). */
  meta?: string;
  button?: { label: string; url: string };
  tracker?: { steps: TrackerStep[]; current: number };
  details?: Detail[];
  info?: { title: string; lines: string[] };
  asset: Asset;
  forceDark?: boolean;
  social?: { instagram?: string; tiktok?: string };
}

function detailsTable(rows: Detail[]): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows.map((r, i) => `<tr><td class="em-mut em-rule" style="padding:11px 0;${i ? `border-top:1px solid ${C.rule};` : ''}font-family:${SANS};font-size:14px;line-height:20px;color:${C.muted}">${esc(r.label)}</td><td align="right" class="em-tx em-rule" style="padding:11px 0;${i ? `border-top:1px solid ${C.rule};` : ''}font-family:${SANS};font-size:14px;line-height:20px;color:${C.ink}">${esc(r.value)}</td></tr>`).join('')}</table>`;
}

export function buildMessage(o: MessageOpts): { subject: string; html: string; text: string } {
  const a = o.asset;
  const body = `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" style="padding:20px 0 0"><img class="em-light" src="${a('ic-valider-bordeaux.png')}" width="34" height="34" alt="" style="display:inline-block;width:34px;height:34px"><img class="em-dark" src="${a('ic-valider-creme.png')}" width="34" height="34" alt="" style="width:34px;height:34px"></td></tr>
<tr><td align="center" class="em-tx em-title" style="padding:16px 0 0;font-family:${SERIF};font-size:28px;line-height:36px;font-weight:700;color:${C.ink}">${esc(o.title)}</td></tr>
${o.paragraphs.map((p) => `<tr><td align="center" class="em-mut" style="padding:12px 8px 0;font-family:${SANS};font-size:15px;line-height:23px;color:${C.muted}">${esc(p)}</td></tr>`).join('')}
${o.meta ? `<tr><td align="center" class="em-mut" style="padding:14px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.muted}">${esc(o.meta)}</td></tr>` : ''}
${o.button ? `<tr><td style="padding:26px 0 0">${button(o.button.label, o.button.url)}</td></tr>` : ''}
${o.tracker ? `<tr><td style="padding:34px 0 0">${tracker(o.tracker.steps, o.tracker.current, a)}</td></tr>` : ''}
${o.details?.length ? `<tr><td style="padding:34px 0 0">${rule()}</td></tr><tr><td style="padding:10px 0 0">${detailsTable(o.details)}</td></tr>` : ''}
${o.info ? `<tr><td style="padding:26px 0 0">${rule()}</td></tr><tr><td style="padding:24px 0 0">${infoBlock('lieu', o.info.title, o.info.lines, a)}</td></tr>` : ''}
</table>`;
  const html = renderEmail({ title: o.subject, preheader: o.preheader, body, asset: a, forceDark: o.forceDark, social: o.social });
  const text = [o.title, '', ...o.paragraphs, o.meta ?? '', o.button ? `${o.button.label} : ${o.button.url}` : '',
    ...(o.details ?? []).map((d) => `${d.label} : ${d.value}`), o.info ? `${o.info.title} : ${o.info.lines.join(', ')}` : '',
    '', 'Besoin d’aide ? contact@ezial.net', '© 2026 Ezial · www.ezial.net'].filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
  return { subject: o.subject, html, text };
}

const DELIVERY_STEPS: TrackerStep[] = [
  { label: 'Confirmée', icon: 'confirmee' }, { label: 'En préparation', icon: 'preparation' },
  { label: 'En livraison', icon: 'livraison' }, { label: 'Livrée', icon: 'livree' },
];
const GP_STEPS: TrackerStep[] = [
  { label: 'Confirmée', icon: 'confirmee' }, { label: 'Expédiée', icon: 'livraison' },
  { label: 'Arrivée', icon: 'livree' }, { label: 'Récupérée', icon: 'preparation' },
];

export interface Common { asset: Asset; forceDark?: boolean; social?: { instagram?: string; tiktok?: string } }
const SITE = 'https://www.ezial.net';

export const welcome = (c: Common, firstName: string) => buildMessage({ ...c, subject: 'Bienvenue sur Ezial', preheader: 'Votre compte est créé.',
  title: `Bienvenue sur Ezial, ${firstName} !`, paragraphs: ['Votre compte est créé. Découvrez les boutiques sénégalaises et commandez en quelques clics.'],
  button: { label: 'Découvrir Ezial', url: SITE } });

export const paymentReceived = (c: Common, d: { orderNumber: string; amount: number; method: string; date: Date; url: string }) => buildMessage({ ...c,
  subject: `Paiement reçu · commande ${d.orderNumber}`, preheader: `Nous avons reçu ${fcfa(d.amount)}.`,
  title: 'Paiement reçu', paragraphs: ['Nous avons bien reçu votre paiement. Merci !'],
  details: [{ label: 'Commande', value: d.orderNumber }, { label: 'Montant', value: fcfa(d.amount) }, { label: 'Moyen de paiement', value: d.method }, { label: 'Date', value: dateFr(d.date) }],
  button: { label: 'Voir ma commande', url: d.url } });

export const preparing = (c: Common, d: { orderNumber: string; url: string }) => buildMessage({ ...c,
  subject: `Commande ${d.orderNumber} en préparation`, preheader: 'Les boutiques préparent vos articles.',
  title: 'Votre commande est en préparation', paragraphs: ['Les boutiques préparent vos articles avec soin.'], meta: `Commande n° ${d.orderNumber}`,
  tracker: { steps: DELIVERY_STEPS, current: 1 }, button: { label: 'Suivre ma commande', url: d.url } });

export const outForDelivery = (c: Common, d: { orderNumber: string; url: string; address: string; eta?: string }) => buildMessage({ ...c,
  subject: `Commande ${d.orderNumber} en route`, preheader: 'Votre livreur est en chemin.',
  title: 'Votre commande est en route', paragraphs: ['Votre livreur est en chemin. Gardez votre téléphone à portée de main.'], meta: `Commande n° ${d.orderNumber}`,
  tracker: { steps: DELIVERY_STEPS, current: 2 }, info: { title: 'Livraison', lines: [d.address, ...(d.eta ? [`Délai estimé : ${d.eta}`] : [])] },
  button: { label: 'Suivre ma commande', url: d.url } });

export const delivered = (c: Common, d: { orderNumber: string; url: string }) => buildMessage({ ...c,
  subject: `Commande ${d.orderNumber} livrée`, preheader: 'Merci pour votre confiance.',
  title: 'Votre commande est livrée', paragraphs: ['Merci pour votre confiance. Nous espérons que vos articles vous plaisent.'], meta: `Commande n° ${d.orderNumber}`,
  tracker: { steps: DELIVERY_STEPS, current: 3 }, button: { label: 'Donner mon avis', url: d.url } });

export const cancelled = (c: Common, d: { orderNumber: string; url: string; reason?: string }) => buildMessage({ ...c,
  subject: `Commande ${d.orderNumber} annulée`, preheader: 'Votre commande a été annulée.',
  title: 'Votre commande est annulée', paragraphs: ['Si un paiement avait été reçu, il vous sera remboursé. Nous vous écrirons à ce moment-là.'], meta: `Commande n° ${d.orderNumber}`,
  details: d.reason ? [{ label: 'Motif', value: d.reason }] : undefined, button: { label: 'Voir ma commande', url: d.url } });

export const refunded = (c: Common, d: { orderNumber: string; amount: number; method: string; url: string }) => buildMessage({ ...c,
  subject: `Remboursement de la commande ${d.orderNumber}`, preheader: `${fcfa(d.amount)} remboursés.`,
  title: 'Remboursement effectué', paragraphs: [`Nous vous avons remboursé ${fcfa(d.amount)} sur votre compte ${d.method}.`],
  details: [{ label: 'Commande', value: d.orderNumber }, { label: 'Montant remboursé', value: fcfa(d.amount) }, { label: 'Compte', value: d.method }],
  button: { label: 'Voir ma commande', url: d.url } });

export const sellerWelcome = (c: Common, firstName: string) => buildMessage({ ...c,
  subject: 'Votre compte vendeur Ezial est prêt', preheader: 'Il vous reste à compléter votre boutique.',
  title: `Bienvenue parmi les vendeuses Ezial, ${firstName} !`, paragraphs: ['Votre compte est confirmé. Il vous reste à compléter votre boutique et à ajouter vos premiers produits.'],
  button: { label: 'Ouvrir ma boutique', url: `${SITE}/pro` } });

export const gpShipped = (c: Common, d: { orderNumber: string; url: string; destination: string; delay?: string }) => buildMessage({ ...c,
  subject: `Commande ${d.orderNumber} expédiée`, preheader: `Votre colis part vers ${d.destination}.`,
  title: 'Votre colis est parti', paragraphs: [`Votre commande est expédiée vers ${d.destination}. À son arrivée, vous recevrez l’adresse de récupération.`], meta: `Commande n° ${d.orderNumber}`,
  tracker: { steps: GP_STEPS, current: 1 }, details: d.delay ? [{ label: 'Délai estimé', value: d.delay }] : undefined,
  button: { label: 'Suivre ma commande', url: d.url } });

export const gpArrived = (c: Common, d: { orderNumber: string; url: string; city: string; address: string; phone?: string; note?: string }) => buildMessage({ ...c,
  subject: `Commande ${d.orderNumber} arrivée à ${d.city}`, preheader: 'Voici où récupérer votre colis.',
  title: 'Votre colis est arrivé', paragraphs: [`Votre commande est arrivée à ${d.city}. Munissez-vous de votre numéro de commande pour la récupérer.`], meta: `Commande n° ${d.orderNumber}`,
  tracker: { steps: GP_STEPS, current: 2 },
  info: { title: 'Adresse de récupération', lines: [d.address, ...(d.phone ? [`Tél. ${d.phone}`] : []), ...(d.note ? [d.note] : [])] },
  button: { label: 'Suivre ma commande', url: d.url } });

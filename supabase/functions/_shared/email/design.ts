// Système de design des e-mails transactionnels Ezial (HTML pour Gmail, Outlook, Apple Mail).
// Tableaux de présentation + CSS en ligne ; le mode sombre passe par @media (prefers-color-scheme: dark) et par
// [data-ogsc] (Outlook.com). Chaque e-mail = renderEmail({ ..., body }) avec les briques ci-dessous.
// TypeScript pur, sans accès réseau : testable et prévisualisable hors ligne (scripts/email-preview.mjs).
// Identité : bordeaux #5A0D1E, rouge rubis #8C1024, crème #F8F3EE, beige #D8C6C2 ; Playfair Display (titres), Inter (texte).

export const C = {
  bordeaux: '#5A0D1E', rubis: '#8C1024', creme: '#F8F3EE', beige: '#D8C6C2',
  ink: '#1C1517', muted: '#7A6E6A', rule: '#EAE2DD', white: '#FFFFFF', grey: '#B9AFAB',
  dark: { bg: '#17110F', ink: '#F3ECE6', muted: '#A99D97', rule: '#352A2B', accent: '#F3ECE6', button: '#8C1024' },
};

export type Asset = (file: string) => string;

export const SERIF = "'Playfair Display',Georgia,'Times New Roman',serif";
export const SANS = "Inter,'Helvetica Neue',Helvetica,Arial,sans-serif";

export function esc(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** 25 000 FCFA (espaces insécables). */
export function fcfa(n: number): string {
  return `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')}\u00A0FCFA`;
}

/** 19 décembre 2026 (heure de Dakar). */
export function dateFr(d: Date): string {
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Dakar' }).format(d);
}

// ── Mode sombre : mêmes règles pour le système (prefers-color-scheme), Outlook.com ([data-ogsc]) et l'aperçu (.dm). ──
const DARK_RULES: [string, string][] = [
  ['.em-bg', `background-color:${C.dark.bg}!important`],
  ['.em-tx', `color:${C.dark.ink}!important`],
  ['.em-mut', `color:${C.dark.muted}!important`],
  ['.em-acc', `color:${C.dark.accent}!important`],
  ['.em-rule', `border-color:${C.dark.rule}!important`],
  ['.em-rail-off', `background-color:${C.dark.rule}!important`],
  ['.em-rail-on', `background-color:${C.dark.accent}!important`],
  ['.em-btn', `background-color:${C.dark.button}!important`],
  ['.em-btn a', 'color:#FFFFFF!important'],
  ['.em-light', 'display:none!important;max-height:0!important;overflow:hidden!important'],
  ['.em-dark', 'display:inline-block!important;max-height:none!important;overflow:visible!important'],
  ['.em-photo', 'opacity:.94'],
];

function darkCss(): string {
  const body = (prefix: string) => DARK_RULES.map(([s, d]) => `${prefix}${s}{${d}}`).join('');
  return `@media (prefers-color-scheme:dark){${body('')}}${DARK_RULES.map(([s, d]) => `[data-ogsc] ${s}{${d}}`).join('')}${body('.dm ')}`;
}

const HEAD_CSS = `
body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%}
img{border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic}
table{border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0}
a{color:inherit}
a[x-apple-data-detectors],.em-link a,u+#body a,#MessageViewBody a{color:inherit!important;text-decoration:none!important;font-size:inherit!important;font-family:inherit!important;font-weight:inherit!important;line-height:inherit!important}
.em-dark{display:none;max-height:0;overflow:hidden}
@media (max-width:480px){.em-pad{padding-left:20px!important;padding-right:20px!important}.em-title{font-size:24px!important}}
`;

export interface EmailOptions {
  /** Titre du document (objet de l'e-mail). */
  title: string;
  /** Aperçu affiché dans la boîte de réception, masqué dans le message. */
  preheader: string;
  /** Contenu : briques ci-dessous, déjà échappées. */
  body: string;
  asset: Asset;
  /** Prévisualisation du mode sombre sans changer le réglage du navigateur. */
  forceDark?: boolean;
  year?: number;
  social?: { instagram?: string; tiktok?: string };
}

export function renderEmail(o: EmailOptions): string {
  const a = o.asset;
  const year = o.year ?? new Date().getFullYear();
  const pad = '28px';
  const social = [
    o.social?.instagram ? `<a href="${esc(o.social.instagram)}" style="display:inline-block;margin:0 9px;text-decoration:none"><img class="em-light" src="${a('social-instagram-gris.png')}" width="20" height="20" alt="Instagram" style="display:inline-block"><img class="em-dark" src="${a('social-instagram-creme.png')}" width="20" height="20" alt="Instagram"></a>` : '',
    o.social?.tiktok ? `<a href="${esc(o.social.tiktok)}" style="display:inline-block;margin:0 9px;text-decoration:none"><img class="em-light" src="${a('social-tiktok-gris.png')}" width="20" height="20" alt="TikTok" style="display:inline-block"><img class="em-dark" src="${a('social-tiktok-creme.png')}" width="20" height="20" alt="TikTok"></a>` : '',
  ].join('');
  return `<!doctype html>
<html lang="fr" xmlns="http://www.w3.org/1999/xhtml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>${esc(o.title)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Playfair+Display:wght@600;700&display=swap" rel="stylesheet">
<style>${HEAD_CSS}${darkCss()}</style>
</head>
<body id="body" class="${o.forceDark ? 'dm ' : ''}em-bg" style="margin:0;padding:0;background-color:${C.white};font-family:${SANS};color:${C.ink}">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${esc(o.preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="em-bg" style="background-color:${C.white}"><tr><td align="center">
<!--[if mso]><table role="presentation" width="600" align="center" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;margin:0 auto">
  <tr><td align="center" class="em-pad" style="padding:34px ${pad} 8px">
    <a href="https://www.ezial.net" style="text-decoration:none"><img class="em-light" src="${a('ezial-bordeaux.png')}" width="132" height="26" alt="EZIAL" style="display:inline-block;width:132px;height:auto"><img class="em-dark" src="${a('ezial-creme.png')}" width="132" height="26" alt="EZIAL" style="width:132px;height:auto"></a>
  </td></tr>
  <tr><td class="em-pad" style="padding:8px ${pad} 0">${o.body}</td></tr>
  <tr><td class="em-pad" style="padding:44px ${pad} 40px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="em-rule" style="border-top:1px solid ${C.rule};font-size:0;line-height:0;height:1px">&nbsp;</td></tr></table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="padding:26px 0 0">
      <img class="em-light" src="${a('papillon-bordeaux.png')}" width="26" height="22" alt="Ezial" style="display:inline-block;width:26px;height:auto"><img class="em-dark" src="${a('papillon-creme.png')}" width="26" height="22" alt="Ezial" style="width:26px;height:auto">
    </td></tr>
    ${social ? `<tr><td align="center" style="padding:16px 0 0;font-size:0">${social}</td></tr>` : ''}
    <tr><td align="center" class="em-mut em-link" style="padding:22px 0 0;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted}">Besoin d’aide&nbsp;?<br><a href="mailto:contact@ezial.net" class="em-tx" style="color:${C.ink};text-decoration:none">contact@ezial.net</a></td></tr>
    <tr><td align="center" class="em-mut em-link" style="padding:18px 0 0;font-family:${SANS};font-size:12px;line-height:19px;color:${C.muted}">© ${year} Ezial<br><a href="https://www.ezial.net" class="em-mut" style="color:${C.muted};text-decoration:none">www.ezial.net</a></td></tr>
    </table>
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}

// ── Briques ──────────────────────────────────────────────────────────────────

export function spacer(h: number): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="height:${h}px;font-size:0;line-height:0">&nbsp;</td></tr></table>`;
}

export function rule(): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="em-rule" style="border-top:1px solid ${C.rule};font-size:0;line-height:0;height:1px">&nbsp;</td></tr></table>`;
}

/** Titre de section discret (petites capitales grises). */
export function sectionLabel(text: string): string {
  return `<p class="em-mut" style="margin:0;font-family:${SANS};font-size:11px;line-height:16px;letter-spacing:1.6px;text-transform:uppercase;color:${C.muted}">${esc(text)}</p>`;
}

/** Bouton rectangulaire bordeaux, légèrement arrondi, pleine largeur. */
export function button(label: string, url: string): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" class="em-btn" bgcolor="${C.bordeaux}" style="background-color:${C.bordeaux};border-radius:4px">
<a href="${esc(url)}" style="display:block;padding:16px 20px;font-family:${SANS};font-size:15px;font-weight:600;line-height:20px;letter-spacing:.3px;color:#FFFFFF;text-decoration:none">${esc(label)}</a></td></tr></table>`;
}

export interface TrackerStep { label: string; icon: 'confirmee' | 'preparation' | 'livraison' | 'livree' }

/** Suivi visuel : icônes linéaires, étape en cours en gras, rail fin (bordeaux = atteint, gris clair = à venir). */
export function tracker(steps: TrackerStep[], current: number, asset: Asset): string {
  const n = steps.length;
  const w = Math.floor(100 / n);
  const cells = steps.map((s, i) => {
    const done = i <= current;
    const here = i === current;
    const icon = done
      ? `<img class="em-light" src="${asset(`ic-${s.icon}-bordeaux.png`)}" width="22" height="22" alt="" style="display:inline-block;width:22px;height:22px"><img class="em-dark" src="${asset(`ic-${s.icon}-creme.png`)}" width="22" height="22" alt="" style="width:22px;height:22px">`
      : `<img src="${asset(`ic-${s.icon}-gris.png`)}" width="22" height="22" alt="" style="display:inline-block;width:22px;height:22px">`;
    const label = `<span class="${done ? 'em-acc' : 'em-mut'}" style="font-family:${SANS};font-size:11px;line-height:15px;${here ? 'font-weight:600;' : ''}color:${done ? C.bordeaux : C.grey}">${esc(s.label)}</span>`;
    return `<td width="${w}%" align="center" valign="top" style="padding:0 2px">${icon}<br><span style="display:block;height:6px;line-height:6px;font-size:0">&nbsp;</span>${label}</td>`;
  }).join('');
  const rail = steps.map((_, i) => `<td width="${w}%" style="padding:0 2px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td class="${i <= current ? 'em-rail-on' : 'em-rail-off'}" height="3" bgcolor="${i <= current ? C.bordeaux : C.rule}" style="height:3px;font-size:0;line-height:0;background-color:${i <= current ? C.bordeaux : C.rule}">&nbsp;</td></tr></table></td>`).join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>${cells}</tr><tr><td colspan="${n}" style="height:12px;font-size:0;line-height:0">&nbsp;</td></tr><tr>${rail}</tr></table>`;
}

export interface Line { name: string; options?: string; qty: string; price: number; imageUrl?: string }

/** Article : photo à gauche (80 px, proportions conservées), nom, options, quantité, prix à droite. */
export function itemRow(l: Line, last: boolean): string {
  const border = last ? '' : `border-bottom:1px solid ${C.rule};`;
  const img = l.imageUrl
    ? `<td width="80" valign="top" class="${last ? '' : 'em-rule'}" style="padding:16px 0;${border}"><img class="em-photo" src="${esc(l.imageUrl)}" width="80" alt="${esc(l.name)}" style="display:block;width:80px;height:auto;max-height:130px;border-radius:2px;background-color:${C.creme}"></td>`
    : '';
  return `<tr>${img}<td valign="top" class="${last ? '' : 'em-rule'}" style="padding:16px 12px 16px ${l.imageUrl ? '14px' : '0'};${border}">
<p class="em-tx" style="margin:0;font-family:${SANS};font-size:14px;line-height:20px;font-weight:600;color:${C.ink}">${esc(l.name)}</p>
${l.options ? `<p class="em-mut" style="margin:3px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.muted}">${esc(l.options)}</p>` : ''}
<p class="em-mut" style="margin:3px 0 0;font-family:${SANS};font-size:12px;line-height:18px;color:${C.muted}">Qté&nbsp;: ${esc(l.qty)}</p></td>
<td valign="top" align="right" class="${last ? '' : 'em-rule'}" style="padding:16px 0;${border}white-space:nowrap"><p class="em-tx" style="margin:0;font-family:${SANS};font-size:14px;line-height:20px;color:${C.ink}">${fcfa(l.price)}</p></td></tr>`;
}

/** Bloc boutique : petit titre puis ses articles. */
export function shopGroup(shop: string, lines: Line[]): string {
  return `${sectionLabel(`Vendu par ${shop}`)}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:2px">${lines.map((l, i) => itemRow(l, i === lines.length - 1)).join('')}</table>`;
}

export interface Amount { label: string; value: string; strong?: boolean }

/** Montants : libellés à gauche, prix à droite ; le total ressort. */
export function amounts(rows: Amount[]): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${rows.map((r) => r.strong
    ? `<tr><td class="em-rule" style="padding:14px 0 0;border-top:1px solid ${C.rule};font-family:${SANS};font-size:16px;line-height:24px;font-weight:700;color:${C.ink}"><span class="em-tx">${esc(r.label)}</span></td><td class="em-rule" align="right" style="padding:14px 0 0;border-top:1px solid ${C.rule};font-family:${SANS};font-size:18px;line-height:24px;font-weight:700;white-space:nowrap;color:${C.ink}"><span class="em-tx">${r.value}</span></td></tr>`
    : `<tr><td class="em-mut" style="padding:5px 0;font-family:${SANS};font-size:14px;line-height:20px;color:${C.muted}">${esc(r.label)}</td><td align="right" class="em-tx" style="padding:5px 0;font-family:${SANS};font-size:14px;line-height:20px;white-space:nowrap;color:${C.ink}">${r.value}</td></tr>`).join('')}</table>`;
}

/** Section avec petite icône : titre puis lignes de texte. */
export function infoBlock(icon: 'lieu', title: string, lines: string[], asset: Asset): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
<td width="30" valign="top" style="padding-top:1px"><img class="em-light" src="${asset(`ic-${icon}-bordeaux.png`)}" width="18" height="18" alt="" style="display:inline-block;width:18px;height:18px"><img class="em-dark" src="${asset(`ic-${icon}-creme.png`)}" width="18" height="18" alt="" style="width:18px;height:18px"></td>
<td valign="top"><p class="em-tx" style="margin:0 0 4px;font-family:${SANS};font-size:14px;line-height:20px;font-weight:600;color:${C.ink}">${esc(title)}</p>
${lines.map((t) => `<p class="em-mut em-link" style="margin:0;font-family:${SANS};font-size:14px;line-height:21px;color:${C.muted}">${esc(t)}</p>`).join('')}</td></tr></table>`;
}

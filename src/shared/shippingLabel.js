// Étiquette d'expédition Ezial, format thermique 4 × 6 pouces (288 × 432 pt), portrait.
// Reproduit la référence validée (docs/identite/etiquettes-4x6-reference.pdf) : mêmes marges (16 pt),
// mêmes lignes de base, tailles de police, séparateurs de 0,7 pt et emplacement du QR code (77 × 77 pt
// en bas à gauche, marge blanche de 4 modules incluse). Deux variantes : livraison standard à Dakar et
// expédition par GP. Tout est dessiné en SVG vectoriel (texte noir sur fond blanc, QR en carrés nets) ;
// le texte vient des données du colis, la mesure du texte est injectée (canvas du navigateur).
// JavaScript pur, sans dépendance au DOM : types dans shippingLabel.d.ts.

export const LABEL_WIDTH_PT = 288;
export const LABEL_HEIGHT_PT = 432;
const MARGIN = 16;
const RIGHT = LABEL_WIDTH_PT - MARGIN; // 272
const CONTENT_W = RIGHT - MARGIN; // 256
const RULE_W = 0.7;
const FONT = "Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif";

// Lignes de base de la référence (coordonnées depuis le haut de la page, en points).
const Y = {
  brand: 38, count: 33, rule1: 50, service: 70, destination: 103, rule2: 118,
  bodyStart: 118, rule4: 323, refLabel: 355, refValue: 375, footer: 419,
};
const QR = { x: 12, y: 331, size: 77, quietModules: 4 };
const REF_X = 98;
// Papillon (rapport 283 × 240) : même hauteur que les capitales de « Ezial ».
const LOGO = { w: 26, h: 22 };

/**
 * Contenu du QR code : le lien de suivi de la commande (jamais de coordonnées ni de code de remise). Un appareil photo
 * l'ouvre directement ; l'ancien contenu « EZIAL|COLIS:…|CMD:… » était du texte que le téléphone ne pouvait pas ouvrir.
 * La page demande la connexion du compte de la commande. Le code du colis reste écrit en clair sur l'étiquette.
 */
export function labelQrPayload(orderNumber) {
  const n = String(orderNumber ?? '').trim();
  return n ? `https://www.ezial.net/suivi/${encodeURIComponent(n)}` : 'https://www.ezial.net/profil';
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function fitSize(measure, text, bold, size, minSize, width) {
  let s = size;
  while (s > minSize && measure(text, s, bold) > width) s -= 0.5;
  return s;
}

function ellipsize(measure, text, size, bold, width) {
  if (measure(text, size, bold) <= width) return text;
  let t = text;
  while (t.length > 1 && measure(`${t}…`, size, bold) > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Coupe en lignes de largeur maximale ; au-delà de maxLines, la dernière ligne finit par « … ». */
function wrap(measure, text, size, bold, width, maxLines) {
  const words = clean(text).split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (measure(next, size, bold) <= width || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines.map((l) => ellipsize(measure, l, size, bold, width));
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = ellipsize(measure, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, size, bold, width);
  return kept;
}

function text(x, y, value, size, bold, anchor = 'start') {
  return `<text x="${x}" y="${y.toFixed(2)}" font-size="${size}" font-weight="${bold ? 700 : 400}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}>${esc(value)}</text>`;
}
const rule = (y) => `<line x1="${MARGIN}" y1="${y}" x2="${RIGHT}" y2="${y}" stroke="#000" stroke-width="${RULE_W}"/>`;

/**
 * Sections du corps (entre le 2e séparateur et le bloc du QR), avec les espacements de la référence :
 * libellé à +21 pt du séparateur, ligne principale à +25 (nom) / +21 (adresse), lignes secondaires à +21 / +18,
 * séparateur à +16 après la dernière ligne. Les lignes longues passent à la ligne puis sont raccourcies (« … »)
 * pour ne jamais déborder sur le bloc du QR code.
 */
function bodySections(d) {
  const sections = [];
  sections.push({ label: 'DESTINATAIRE', main: { text: d.recipientName || 'Destinataire', size: 21, bold: true, fit: true, gap: 25 },
    sub: d.recipientPhone ? { text: d.recipientPhone, size: 15, bold: false, gap: 21 } : null });
  if (d.kind === 'gp') {
    if (d.pickupName || d.pickupAddress) sections.push({ label: 'POINT DE RETRAIT', title: d.postForwarding ? 'ENVOI LA POSTE' : undefined, main: d.pickupName ? { text: d.pickupName, size: 16, bold: true, gap: 21 } : null,
      sub: d.pickupAddress ? { text: d.pickupAddress, size: 12, bold: false, gap: 18 } : null, separate: false });
    if (d.gpContact) sections.push({ label: 'CONTACT GP', main: { text: d.gpContact, size: 14, bold: false, gap: 20 }, separate: true });
  } else {
    if (d.address || d.landmark) sections.push({ label: 'ADRESSE DE LIVRAISON', main: d.address ? { text: d.address, size: 16, bold: true, gap: 21 } : null,
      sub: d.landmark ? { text: d.landmark, size: 12, bold: false, gap: 18 } : null, separate: false });
    if (d.instructions) sections.push({ label: 'CONSIGNE AU LIVREUR', main: { text: d.instructions, size: 14, bold: false, gap: 20 }, separate: true });
  }
  return sections;
}

function layoutBody(d, measure, maxLines, scale = 1) {
  const parts = [];
  const k = (v) => v * scale;
  let y = Y.bodyStart;
  const sections = bodySections(d);
  sections.forEach((s, i) => {
    // Écart jusqu'au libellé (référence) : 21 après le 2e séparateur, 19 après un séparateur du corps, 28 après une ligne de texte.
    if (i > 0 && s.separate) { y += k(16); parts.push(rule(y)); }
    y += k(i === 0 ? 21 : s.separate ? 19 : 28);
    parts.push(text(MARGIN, y, s.title || s.label, 9, true));
    for (const [key, item] of [['main', s.main], ['sub', s.sub]]) {
      if (!item) continue;
      const limit = maxLines[`${s.label}:${key}`] ?? 1;
      if (item.fit) {
        const size = fitSize(measure, item.text, item.bold, k(item.size), 15 * scale, CONTENT_W);
        y += k(item.gap);
        parts.push(text(MARGIN, y, ellipsize(measure, item.text, size, item.bold, CONTENT_W), size, item.bold));
        continue;
      }
      const size = k(item.size);
      const lines = wrap(measure, item.text, size, item.bold, CONTENT_W, limit);
      lines.forEach((line, n) => { y += n === 0 ? k(item.gap) : size * 1.2; parts.push(text(MARGIN, y, line, Number(size.toFixed(2)), item.bold)); });
    }
  });
  return { parts, bottom: y };
}

/**
 * SVG d'une étiquette (une page 4 × 6 pouces).
 * data : { kind: 'standard' | 'gp', parcelIndex, parcelCount, destination, recipientName, recipientPhone,
 *          address, landmark, instructions (standard) | pickupName, pickupAddress, gpContact (GP),
 *          parcelCode, orderNumber, shopName, footer? }
 * qrModules : matrice booléenne du QR code (QRCode.create(...).modules), ou null.
 * measure(text, sizePt, bold) : largeur en points.
 */
export function shippingLabelSvg(data, qrModules, measure) {
  const d = { ...data };
  for (const k of Object.keys(d)) if (typeof d[k] === 'string') d[k] = clean(d[k]);
  const out = [];
  out.push(`<rect width="${LABEL_WIDTH_PT}" height="${LABEL_HEIGHT_PT}" fill="#fff"/>`);
  // En-tête : papillon officiel en noir (public/icons/papillon-noir.png, recoloré, jamais redessiné) puis « Ezial ».
  if (d.logoHref) {
    out.push(`<image href="${esc(d.logoHref)}" x="${MARGIN}" y="17" width="${LOGO.w}" height="${LOGO.h}" preserveAspectRatio="xMinYMid meet"/>`);
    out.push(text(MARGIN + LOGO.w + 6, Y.brand, 'Ezial', 25, true));
  } else {
    out.push(text(MARGIN, Y.brand, 'Ezial', 25, true));
  }
  const count = `COLIS  ${Math.max(1, d.parcelIndex || 1)} / ${Math.max(1, d.parcelCount || 1)}`;
  out.push(`<text x="266.58" y="${Y.count}" font-size="10" font-weight="700" text-anchor="end" xml:space="preserve">${esc(count)}</text>`);
  out.push(rule(Y.rule1));
  // Service et destination (premier élément lisible)
  out.push(text(MARGIN, Y.service, d.kind === 'gp' ? 'EXPÉDITION PAR GP' : 'LIVRAISON STANDARD', 11, true));
  const dest = d.destination || (d.kind === 'gp' ? 'Destination à compléter' : 'Dakar');
  const destSize = fitSize(measure, dest, true, 26, 14, CONTENT_W);
  out.push(text(MARGIN, Y.destination, ellipsize(measure, dest, destSize, true, CONTENT_W), destSize, true));
  out.push(rule(Y.rule2));
  // Corps : on réduit le nombre de lignes jusqu'à ce que tout tienne au-dessus du bloc du QR code.
  const attempts = [
    { 'ADRESSE DE LIVRAISON:main': 2, 'ADRESSE DE LIVRAISON:sub': 2, 'CONSIGNE AU LIVREUR:main': 2, 'POINT DE RETRAIT:main': 2, 'POINT DE RETRAIT:sub': 2, 'CONTACT GP:main': 1 },
    { 'ADRESSE DE LIVRAISON:main': 2, 'ADRESSE DE LIVRAISON:sub': 1, 'CONSIGNE AU LIVREUR:main': 1, 'POINT DE RETRAIT:main': 1, 'POINT DE RETRAIT:sub': 2, 'CONTACT GP:main': 1 },
    {},
  ];
  // D'abord resserrer le corps (jusqu'à 80 %) en gardant toutes les lignes, ensuite seulement raccourcir.
  let body = null;
  search: for (const a of attempts) {
    for (const scale of [1, 0.92, 0.86, 0.8]) {
      body = layoutBody(d, measure, a, scale);
      if (body.bottom + 16 * scale <= Y.rule4) break search;
    }
  }
  out.push(...body.parts);
  out.push(rule(Y.rule4));
  // Bloc du bas : QR (zone réservée, rien ne peut la recouvrir) et références lisibles à l'œil.
  if (qrModules && qrModules.length) {
    const n = qrModules.length;
    const cell = QR.size / (n + 2 * QR.quietModules);
    const off = QR.quietModules * cell;
    const cells = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!qrModules[r][c]) continue;
        let run = 1;
        while (c + run < n && qrModules[r][c + run]) run++;
        cells.push(`M${(QR.x + off + c * cell).toFixed(3)} ${(QR.y + off + r * cell).toFixed(3)}h${(run * cell).toFixed(3)}v${cell.toFixed(3)}h${(-run * cell).toFixed(3)}z`);
        c += run - 1;
      }
    }
    out.push(`<rect x="${QR.x}" y="${QR.y}" width="${QR.size}" height="${QR.size}" fill="#fff"/>`);
    out.push(`<path d="${cells.join('')}" fill="#000" shape-rendering="crispEdges"/>`);
  }
  const refW = RIGHT - REF_X;
  out.push(text(REF_X, Y.refLabel, 'RÉFÉRENCE COLIS', 9, true));
  const code = d.parcelCode || '—';
  const codeSize = fitSize(measure, code, true, 16, 11, refW);
  out.push(text(REF_X, Y.refValue, code, codeSize, true));
  const refs = [d.orderNumber ? `Commande ${d.orderNumber}` : null, d.shopName ? `Boutique : ${d.shopName}` : null].filter(Boolean);
  refs.forEach((r, i) => out.push(text(REF_X, Y.refValue + 15 + i * 12, ellipsize(measure, r, 9, false, refW), 9, false)));
  if (d.footer) out.push(text(MARGIN, Y.footer, d.footer, 8, false));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="4in" height="6in" viewBox="0 0 ${LABEL_WIDTH_PT} ${LABEL_HEIGHT_PT}" font-family="${FONT}" fill="#000">${out.join('')}</svg>`;
}

/** Destination principale : « Dakar · Ouakam » (standard : le quartier en évidence) ou « Montréal · Canada » (GP : ville et pays). */
export function labelDestination(kind, place, country) {
  const p = clean(place);
  if (kind === 'gp') return [p, clean(country)].filter(Boolean).join(' · ') || 'Destination à compléter';
  return p ? `Dakar · ${p}` : 'Dakar';
}

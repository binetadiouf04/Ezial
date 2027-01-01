import { optionsText, personName, type GiftOrder } from './giftOrdersCore';
import { resolveImageUrl } from './supabaseCatalog';

// Photo du colis : une image avec le nom, l'adresse, le numéro et chaque article, pour la personne qui prépare.
// Dessinée dans le navigateur : rien n'est envoyé nulle part. Jamais de prix ni de boutique.
const W = 1080, PAD = 24, COLS = 3, CARD_W = 328, GAP = 24, PHOTO_H = 330, CARD_H = 480;
const font = (size: number, weight = 700) => `${weight} ${size}px Inter, system-ui, sans-serif`;

function wrap(c: CanvasRenderingContext2D, value: string, width: number, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  let last = `${lines[max - 1]}…`;
  while (last.length > 2 && c.measureText(last).width > width) last = `${last.slice(0, -2)}…`;
  return [...lines.slice(0, max - 1), last];
}

const loadPhoto = (path: string) => new Promise<HTMLImageElement | null>((resolve) => {
  const url = resolveImageUrl(path);
  if (!url) { resolve(null); return; }
  const img = new Image();
  const timer = window.setTimeout(() => resolve(null), 12000);
  img.crossOrigin = 'anonymous';
  img.onload = () => { window.clearTimeout(timer); resolve(img); };
  img.onerror = () => { window.clearTimeout(timer); resolve(null); };
  img.src = `${url}${url.includes('?') ? '&' : '?'}colis=1`; // adresse à part : la copie gardée par l'écran n'autorise pas le dessin
});

export async function drawGiftSheet(order: GiftOrder): Promise<File | null> {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c) return null;
  const photos = await Promise.all(order.items.map((i) => loadPhoto(i.photo)));
  c.font = font(30, 600);
  const address = [...wrap(c, order.address || 'Adresse à compléter', W - 60, 3), ...(order.notes ? wrap(c, order.notes, W - 60, 2) : [])];
  const top = 138 + address.length * 42 + 22;
  const count = order.items.reduce((s, i) => s + i.quantity, 0);
  canvas.width = W;
  canvas.height = top + GAP + Math.ceil(order.items.length / COLS) * (CARD_H + 20) + 10;
  c.textBaseline = 'top';
  c.fillStyle = '#F8F3EE'; c.fillRect(0, 0, W, canvas.height);
  c.fillStyle = '#5A0D1E'; c.fillRect(0, 0, W, top);
  c.fillStyle = '#fff'; c.font = font(46); c.fillText(wrap(c, personName(order), W - 60, 1)[0] ?? '', 30, 22);
  c.fillStyle = '#F4D9A8'; c.font = font(28); c.fillText(`Commande ${order.number}`, 30, 88);
  c.fillStyle = '#fff'; c.font = font(30); c.textAlign = 'right'; c.fillText(`${count} article${count > 1 ? 's' : ''}`, W - 30, 86); c.textAlign = 'left';
  c.font = font(30, 600); address.forEach((l, i) => c.fillText(l, 30, 138 + i * 42));

  order.items.forEach((item, i) => {
    const x = PAD + (i % COLS) * (CARD_W + GAP), y = top + GAP + Math.floor(i / COLS) * (CARD_H + 20);
    c.fillStyle = item.note ? '#FFF1D6' : '#fff';
    c.beginPath(); if (typeof c.roundRect === 'function') c.roundRect(x, y, CARD_W, CARD_H, 18); else c.rect(x, y, CARD_W, CARD_H); c.fill();
    if (item.note) { c.strokeStyle = '#8C1024'; c.lineWidth = 5; c.stroke(); }
    const pw = CARD_W - 28, img = photos[i];
    if (img) {
      const k = Math.max(pw / img.naturalWidth, PHOTO_H / img.naturalHeight), sw = pw / k, sh = PHOTO_H / k;
      c.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) * 0.35, sw, sh, x + 14, y + 14, pw, PHOTO_H);
    } else {
      c.fillStyle = '#EFE6E1'; c.fillRect(x + 14, y + 14, pw, PHOTO_H);
      c.fillStyle = '#7a6a66'; c.font = font(22, 600); c.textAlign = 'center'; c.fillText('Sans photo', x + CARD_W / 2, y + PHOTO_H / 2); c.textAlign = 'left';
    }
    c.fillStyle = '#5A0D1E'; c.beginPath(); c.arc(x + 46, y + 46, 26, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.font = font(24); c.textAlign = 'center'; c.fillText(String(i + 1), x + 46, y + 34); c.textAlign = 'left';
    let ty = y + PHOTO_H + 24;
    c.fillStyle = '#1a1a1a'; c.font = font(22);
    for (const l of wrap(c, item.quantity === 1 ? item.name : `${item.quantity} × ${item.name}`, pw, 2)) { c.fillText(l, x + 14, ty); ty += 28; }
    const opt = optionsText(item.options);
    c.font = font(20, 600); c.fillStyle = '#555';
    if (opt) for (const l of wrap(c, opt, pw, item.note ? 1 : 2)) { c.fillText(l, x + 14, ty); ty += 26; }
    c.fillStyle = '#8C1024'; c.font = font(20);
    if (item.note) for (const l of wrap(c, item.note, pw, opt ? 1 : 2)) { c.fillText(l, x + 14, ty); ty += 26; }
  });
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
  return blob && new File([blob], `Colis-${personName(order).replace(/[^\p{L}\p{N}]+/gu, '-')}-${order.number.slice(-3)}.jpg`, { type: 'image/jpeg' });
}

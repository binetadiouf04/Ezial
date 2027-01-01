// Aperçu d'une page de recherche partagée (WhatsApp, iMessage, réseaux) : le mot cherché et la photo d'un article trouvé, au lieu
// de l'aperçu de l'accueil. Utilisé par functions/recherche.js (Cloudflare) ; la liste vient de dist/recherche-apercu.json (build).

const BOTS = /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|skypeuripreview|pinterest|snapchat|viber/i;
export const isPreviewBot = (userAgent) => BOTS.test(String(userAgent ?? ''));

const SMALL_WORDS = new Set(['and', 'et', 'de', 'du', 'des', 'la', 'le', 'les', 'en', 'un', 'une', 'pour', 'sur', 'au', 'aux']);
const words = (text) => String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/)
  .filter((w) => w.length > 1 && !SMALL_WORDS.has(w));

/** Articles dont le nom, la référence ou la boutique contient tous les mots cherchés. */
export function searchPreview(query, items) {
  const wanted = words(query).slice(0, 6);
  if (wanted.length === 0 || !Array.isArray(items)) return null;
  const found = items.filter((i) => {
    const text = words(`${i.n} ${i.r ?? ''} ${i.b ?? ''}`).join(' ');
    return wanted.every((w) => text.includes(w));
  });
  if (found.length === 0) return null;
  const label = String(query).replace(/\s+/g, ' ').trim().slice(0, 40);
  return {
    title: `« ${label} » sur Ezial`,
    description: `${found.length} article${found.length > 1 ? 's' : ''} « ${label} » des boutiques Ezial, à commander en ligne à Dakar.`,
    image: found.find((i) => i.i)?.i ?? null,
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function applyPreview(html, { title, description, image }, url) {
  const set = (attr, key, value) => { html = html.replace(new RegExp(`<meta ${attr}="${key}"[^>]*>`), () => `<meta ${attr}="${key}" content="${esc(value)}" />`); };
  html = html.replace(/<title>.*?<\/title>/s, () => `<title>${esc(title)}</title>`);
  html = html.replace(/<link rel="canonical"[^>]*>/, () => `<link rel="canonical" href="${esc(url)}" />\n    <meta name="robots" content="noindex" />`);
  set('name', 'description', description);
  set('property', 'og:title', title);
  set('property', 'og:description', description);
  set('property', 'og:url', url);
  set('name', 'twitter:title', title);
  set('name', 'twitter:description', description);
  if (image) { set('property', 'og:image', image); set('name', 'twitter:image', image); }
  return html;
}

export const SEARCH_PREVIEW_FILE = '/recherche-apercu.json';
export const SEARCH_PREVIEW_SITE = 'https://ezial.net';

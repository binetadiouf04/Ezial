// Cloudflare Pages Function : seulement /recherche. Les visiteuses reçoivent la page normale, sans aucun changement ; seuls les
// robots d'aperçu (WhatsApp, Facebook…) reçoivent le titre et la photo de la recherche partagée. À la moindre erreur : page normale.
import { applyPreview, isPreviewBot, searchPreview, SEARCH_PREVIEW_FILE, SEARCH_PREVIEW_SITE } from '../src/shared/searchPreview.js';

export async function onRequestGet(context) {
  const { request, env } = context;
  const response = await context.next();
  try {
    const url = new URL(request.url);
    const query = url.searchParams.get('q');
    if (!query || !isPreviewBot(request.headers.get('user-agent')) || !response.ok) return response;
    const list = await env.ASSETS.fetch(new URL(SEARCH_PREVIEW_FILE, url));
    const preview = list.ok ? searchPreview(query, await list.json()) : null;
    if (!preview) return response;
    const html = applyPreview(await response.clone().text(), preview, `${SEARCH_PREVIEW_SITE}/recherche?q=${encodeURIComponent(query)}`);
    const headers = new Headers(response.headers);
    for (const h of ['content-length', 'etag', 'content-encoding']) headers.delete(h);
    return new Response(html, { status: 200, headers });
  } catch {
    return response;
  }
}

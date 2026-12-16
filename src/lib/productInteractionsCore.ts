// Interactions qui alimentent les tendances (vues de fiche, ajouts au panier).
// Code pur, testé par productInteractionsCore.test.mjs. Ne sont jamais
// enregistrées : les espaces Ezial Admin / Ezial Livreur (sous-domaines), Ezial
// Pro (/pro), les aperçus (?apercu, ?preview), les déploiements de test (tout
// autre domaine que ezial.net), les navigateurs automatisés (prérendu, robots).
// Le serveur ignore en plus les administrateurs, testeurs et propriétaires.

export interface InteractionEnv {
  hostname: string;
  pathname: string;
  search: string;
  userAgent: string;
  webdriver?: boolean;
}

const PUBLIC_HOSTS = new Set(['ezial.net', 'www.ezial.net']);
const BOT_RE = /bot|crawl|spider|slurp|headless|prerender|lighthouse|facebookexternalhit|whatsapp|preview/i;

export function shouldRecordInteraction(env: InteractionEnv): boolean {
  if (!PUBLIC_HOSTS.has(env.hostname.toLowerCase())) return false;
  if (env.pathname === '/pro' || env.pathname.startsWith('/pro/')) return false;
  const params = new URLSearchParams(env.search);
  if (params.has('apercu') || params.has('preview')) return false;
  if (env.webdriver) return false;
  if (BOT_RE.test(env.userAgent)) return false;
  return true;
}

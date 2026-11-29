// Contrôles de sécurité partagés par les fonctions Edge. Code pur (aucun
// accès réseau, aucune API Deno) : testé par `npm run test:security`
// (supabase/functions/_shared/guards.test.mjs).

/** Comparaison à durée constante : ne révèle pas où deux secrets diffèrent. */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Secret partagé d'un appel serveur à serveur.
 * - 'unconfigured' : le secret attendu est vide ou trop court → la fonction
 *   refuse TOUT appel (un en-tête vide ne doit jamais suffire).
 * - 'invalid' : secret reçu absent ou différent.
 */
export function checkSharedSecret(received: string | null | undefined, expected: string): 'ok' | 'invalid' | 'unconfigured' {
  if (typeof expected !== 'string' || expected.length < 16) return 'unconfigured';
  if (typeof received !== 'string' || received.length === 0) return 'invalid';
  return safeEqual(received, expected) ? 'ok' : 'invalid';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * Adresse ouverte au clic d'une notification : toujours un chemin interne du
 * site (« /commande/… »), jamais une adresse externe ni « //hôte ».
 */
export function safeInternalPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 300) return '/';
  // « / » suivi d'autre chose que « / » ou « \ » ; aucun caractère de
  // contrôle ni antislash dans le reste.
  if (!/^\/(?![/\\])/.test(value)) return '/';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x5c) return '/';
  }
  return value;
}

export interface PushPayload { userId: string; title: string; body: string; url: string }

/** Valide et borne le contenu d'une notification push. null = requête refusée. */
export function parsePushPayload(input: unknown): PushPayload | null {
  if (!input || typeof input !== 'object') return null;
  const { userId, title, body, url } = input as Record<string, unknown>;
  if (!isUuid(userId)) return null;
  if (typeof title !== 'string' || title.trim() === '') return null;
  if (body !== undefined && body !== null && typeof body !== 'string') return null;
  return {
    userId,
    title: title.slice(0, 120),
    body: typeof body === 'string' ? body.slice(0, 400) : '',
    url: safeInternalPath(url),
  };
}

// Zone de service large autour du Sénégal : hors de cette zone, aucun calcul
// de distance n'est lancé (et donc aucun appel payant à Google).
const SERVICE_AREA = { minLat: 12, maxLat: 17, minLng: -18, maxLng: -11 };
export function isWithinServiceArea(lat: unknown, lng: unknown): boolean {
  return typeof lat === 'number' && typeof lng === 'number'
    && Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= SERVICE_AREA.minLat && lat <= SERVICE_AREA.maxLat
    && lng >= SERVICE_AREA.minLng && lng <= SERVICE_AREA.maxLng;
}

export interface DeliveryFeeRequest { shopIds: string[]; productIds: string[]; clientLat: number; clientLng: number }

const MAX_FEE_PRODUCTS = 100;

/** Valide la demande de frais de livraison. Renvoie un message d'erreur en français sinon. */
export function parseDeliveryFeeRequest(input: unknown, maxShops: number): DeliveryFeeRequest | { error: string } {
  if (!input || typeof input !== 'object') return { error: 'Requête invalide.' };
  const { shopIds, clientLat, clientLng, productIds } = input as Record<string, unknown>;
  if (!Array.isArray(shopIds) || shopIds.length === 0 || shopIds.length > maxShops || !shopIds.every(isUuid)) {
    return { error: 'Nombre de boutiques invalide.' };
  }
  if (new Set(shopIds).size !== shopIds.length) return { error: 'Nombre de boutiques invalide.' };
  if (!isWithinServiceArea(clientLat, clientLng)) return { error: 'Adresse hors de la zone de livraison.' };
  // Produits du panier (facultatif) : permettent de retrouver les points de collecte réels des fournisseurs.
  let products: string[] = [];
  if (productIds !== undefined && productIds !== null) {
    if (!Array.isArray(productIds) || productIds.length > MAX_FEE_PRODUCTS || !productIds.every(isUuid)) {
      return { error: 'Liste de produits invalide.' };
    }
    products = [...new Set(productIds as string[])];
  }
  return { shopIds: shopIds as string[], productIds: products, clientLat: clientLat as number, clientLng: clientLng as number };
}

// ── Double authentification administrateur ───────────────────────────────────

/**
 * Niveau d'assurance (« aal1 » ou « aal2 ») inscrit dans le jeton de session.
 * À n'utiliser qu'après vérification du jeton par Supabase (auth.getUser) :
 * cette fonction ne vérifie pas la signature.
 */
export function jwtAssuranceLevel(authHeader: string | null | undefined): string | null {
  const token = (authHeader ?? '').replace(/^Bearer\s+/i, '').trim();
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded)) as { aal?: unknown };
    return typeof payload.aal === 'string' ? payload.aal : null;
  } catch {
    return null;
  }
}

/**
 * Un administrateur qui a au moins un facteur vérifié doit avoir validé son
 * code (aal2). Sans facteur vérifié, le mot de passe suffit.
 */
export function adminMfaSatisfied(aal: string | null, verifiedFactorCount: number): boolean {
  return verifiedFactorCount <= 0 || aal === 'aal2';
}

// ── Clés de notification (VAPID) ─────────────────────────────────────────────

export type VapidKeyResult = { ok: true; key: string } | { ok: false; reason: string; length: number };

/**
 * Nettoie une clé VAPID collée dans les secrets Supabase (souvent depuis un iPad) :
 * libellé « Private Key: » / « Public Key: », guillemets, espaces, retours à la ligne,
 * caractères invisibles et « = » final retirés ; base64 classique (« + », « / »)
 * converti en base64 « URL-safe ». Puis vérifie la longueur attendue : 32 octets
 * (43 caractères) pour la clé privée, 65 octets (87 caractères, octet 0x04) pour la
 * publique. Le diagnostic ne contient jamais la clé elle-même.
 */
export function normalizeVapidKey(raw: string | null | undefined, kind: 'private' | 'public'): VapidKeyResult {
  const cleaned = (raw ?? '')
    .replace(/^[\s\S]*?(private|public)\s*key\s*:?/i, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '');
  const expected = kind === 'private' ? 43 : 87;
  if (!cleaned) return { ok: false, reason: 'absente', length: 0 };
  if (cleaned.length !== expected) {
    return { ok: false, reason: cleaned.length < expected ? `incomplète (${expected} caractères attendus)` : `trop longue (${expected} caractères attendus)`, length: cleaned.length };
  }
  if (kind === 'public') {
    try {
      const first = atob(cleaned.slice(0, 4).replace(/-/g, '+').replace(/_/g, '/')).charCodeAt(0);
      if (first !== 4) return { ok: false, reason: 'ce n’est pas une clé publique VAPID', length: cleaned.length };
    } catch {
      return { ok: false, reason: 'invalide', length: cleaned.length };
    }
  }
  return { ok: true, key: cleaned };
}

// ── Campagnes : image et bouton (Android) ────────────────────────────────────

/**
 * Image d'une campagne : seulement une image déposée par l'administration dans le
 * stockage public d'Ezial (site-content/push/), en https. Toute autre adresse est ignorée
 * (la notification part alors sans image).
 */
export function safeCampaignImage(value: unknown, supabaseUrl: string): string | null {
  if (typeof value !== 'string' || !value || value.length > 500 || !supabaseUrl) return null;
  if (/[\s"'<>\\]/.test(value)) return null;
  const prefix = `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/site-content/push/`;
  if (!value.startsWith(prefix)) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/** Texte du bouton d'une campagne : 24 caractères au plus, sans caractère de contrôle. */
export function safeActionLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // deno-lint-ignore no-control-regex
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24).trim();
  return text || null;
}

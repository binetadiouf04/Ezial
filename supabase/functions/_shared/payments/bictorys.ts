// Ezial — adaptateur Bictorys, PAIEMENT PAR CARTE BANCAIRE (Visa / Mastercard) uniquement.
//
// Source : documentation officielle Bictorys (docs.bictorys.com : « Intégration », « Comprendre l'API
// de paiement »). Rien d'autre n'est utilisé que ce qui y figure :
//
//   Environnements : test https://api.test.bictorys.com (clés « test_public-… »)
//                    production https://api.bictorys.com (clés « public-… »)
//   Auth           : en-tête « X-Api-Key: {clé publique} » + « Content-Type: application/json »
//   Création       : POST {API}/pay/v1/charges?payment_type=card&payment_category=card  (mode « card », défaut)
//                    POST {API}/pay/v1/charges                                          (mode « hosted » : page Bictorys)
//                    corps : amount (entier, FCFA), currency « XOF », country « SN », paymentReference,
//                    successRedirectUrl, ErrorRedirectUrl (E majuscule), customerObject (recommandé)
//                    réponse 201 : transactionId, redirectUrl, link (page de paiement carte), qrCode, message
//   Statut         : GET {API}/pay/v1/transactions/{transactionId}/status → { status } ; vérification
//                    PONCTUELLE seulement (jamais en boucle) ; GET /pay/v1/charges/{id} n'existe pas.
//   Statuts        : succeeded, authorized (= succeeded), pending, processing, failed, cancelled, reversed
//   Webhook        : en-têtes X-Secret-Key (toujours), X-Webhook-Signature + X-Webhook-Timestamp (optionnels) ;
//                    signature = HMAC-SHA256(secret webhook, `${timestamp}.${corps brut}`) en hexadécimal,
//                    horodatage en millisecondes, refus au-delà de 5 minutes ; sinon comparaison à
//                    durée constante de X-Secret-Key avec le secret.
//                    Contenu : id, merchantId, type « payment », amount, currency, paymentReference,
//                    merchantReference, status, paymentChannel, pspName, paymentMeans (masqué),
//                    merchantFees, customerFees, timestamp…
//                    Bictorys réessaie 3 fois tant qu'il ne reçoit pas HTTP 200.
//   WAF            : 403 en HTML (« Forbidden ») → nouvel essai avec attente exponentielle.
//   Remboursement  : PUT {API}/pay/v1/transactions/{transactionId}/refund (référence de l'API). Le corps et la
//                    clé exigée n'y sont pas décrits : l'appel reste ÉTEINT (BICTORYS_REFUND_API_ENABLED) tant
//                    que Bictorys ne les a pas confirmés ; le remboursement total ou partiel se fait sinon
//                    depuis le dashboard Bictorys (documenté).
//
// Règles :
//   * Ezial ne voit JAMAIS les données de carte : la saisie et le 3-D Secure ont lieu sur la page Bictorys ;
//     aucun champ « paymentMeans » n'est conservé.
//   * le contenu d'un webhook n'est pris en compte qu'après vérification de la signature, puis du
//     statut auprès de l'API ;
//   * aucun secret, aucun numéro de téléphone n'apparaît dans une erreur ou un journal.
//
// TypeScript pur : WebCrypto et `fetch` injectable (aucun appel réseau en test).
import type { FetchLike } from './orange-money.ts';
import { safeEqual } from './orange-money.ts';

export const BICTORYS_URLS = {
  test: 'https://api.test.bictorys.com',
  live: 'https://api.bictorys.com',
} as const;

export type BictorysEnvironment = keyof typeof BICTORYS_URLS;

/** Noms des secrets (Supabase → Edge Functions → Secrets). */
export const BICTORYS_ENV = {
  apiUrl: 'BICTORYS_API_URL',
  apiKey: 'BICTORYS_API_KEY',
  webhookSecret: 'BICTORYS_WEBHOOK_SECRET',
  privateKey: 'BICTORYS_PRIVATE_KEY',
  checkoutMode: 'BICTORYS_CHECKOUT_MODE',
  refundApiEnabled: 'BICTORYS_REFUND_API_ENABLED',
} as const;

const KEY_PREFIX: Record<BictorysEnvironment, string> = { test: 'test_public-', live: 'public-' };
const PRIVATE_PREFIX: Record<BictorysEnvironment, string> = { test: 'test_secret-', live: 'secret-' };

const REQUEST_TIMEOUT_MS = 15000;
const SIGNATURE_WINDOW_MS = 5 * 60 * 1000;
const WAF_RETRIES = 2;
export const MIN_AMOUNT = 100;

/** Statut Bictorys traduit pour Ezial. */
export type CardStatus = 'confirmed' | 'pending' | 'failed' | 'cancelled' | 'reversed' | 'not_found' | 'unknown';

export function mapBictorysStatus(status: unknown): CardStatus {
  switch (typeof status === 'string' ? status.toLowerCase() : '') {
    case 'succeeded':
    case 'authorized':
      return 'confirmed';
    case 'pending':
    case 'processing':
      return 'pending';
    case 'failed':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
    case 'reversed':
      return 'reversed';
    default:
      return 'unknown';
  }
}

export interface ChargeRequest {
  /** Identifiant (uuid) de notre tentative : envoyé comme paymentReference, renvoyé par le webhook. */
  paymentReference: string;
  amount: number;
  successRedirectUrl: string;
  errorRedirectUrl: string;
  customer?: { name?: string | null; phone?: string | null; email?: string | null };
}

export type ChargeResult =
  | { ok: true; transactionId: string; checkoutUrl: string }
  | { ok: false; retryable: boolean; error: string };

export type StatusResult = { ok: true; status: CardStatus; raw: string | null } | { ok: false; retryable: boolean; error: string };

export type RefundResult =
  | { outcome: 'accepted' }
  | { outcome: 'disabled'; error: string }
  | { outcome: 'rejected'; error: string }
  | { outcome: 'uncertain'; error: string };

/** Notification Bictorys, réduite aux champs utiles (jamais les données de carte). */
export interface CardWebhookEvent {
  id: string;
  type: string;
  status: CardStatus;
  rawStatus: string | null;
  amount: number | null;
  currency: string | null;
  paymentReference: string | null;
  merchantReference: string | null;
  merchantFees: number | null;
  paymentChannel: string | null;
}

export type WebhookCheck =
  | { valid: true; method: 'hmac' | 'secret_key'; event: CardWebhookEvent | null }
  | { valid: false; reason: string };

export interface AdapterReadiness {
  configured: boolean;
  ready: boolean;
  environment: BictorysEnvironment | null;
  reason?: string;
  refundApi: boolean;
}

// ── Utilitaires ───────────────────────────────────────────────────────────

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** Montant entier positif (nombre ou chaîne de chiffres), sinon null. */
export function toAmount(v: unknown): number | null {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d+(\.0+)?$/.test(v.trim()) ? Number(v) : NaN);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Téléphone au format attendu par Bictorys (« +221771234567 », sans espaces), sinon null. */
export function normalizeSenegalPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const local = digits.startsWith('221') && digits.length === 12 ? digits.slice(3) : digits;
  return /^7\d{8}$/.test(local) ? `+221${local}` : null;
}

/** Retire secrets et suites de chiffres d'un texte d'erreur. */
function scrub(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join('•••');
  return out
    .replace(/(test_)?(public|secret)-[A-Za-z0-9_-]+/g, '•••')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\d{7,}/g, (m) => m.slice(0, 3) + '•••' + m.slice(-2))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

/** Clé d'API nettoyée : sans blancs ni caractères invisibles, tirets typographiques remplacés par « - ». */
export function cleanKey(value: string): string {
  return value.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\s\u00a0\u200b-\u200f\u2028\u2029\u2060\ufeff]/g, '');
}

type Sleep = (ms: number) => Promise<void>;
const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Adaptateur ────────────────────────────────────────────────────────────

export class BictorysCard {
  readonly environment: BictorysEnvironment | null;
  private apiUrl: string;
  private apiKey: string;
  private webhookSecret: string;
  private privateKey: string;
  private mode: 'card' | 'hosted';
  private refundApi: boolean;
  private problem: string | null;
  private fetchImpl: FetchLike;
  private now: () => number;
  private sleep: Sleep;

  constructor(env: Record<string, string | undefined> = {}, fetchImpl?: FetchLike, opts: { now?: () => number; sleep?: Sleep } = {}) {
    const get = (k: string) => (env[k] ?? '').trim();
    this.fetchImpl = fetchImpl ?? ((url, init) => fetch(url, init));
    this.now = opts.now ?? Date.now;
    this.sleep = opts.sleep ?? realSleep;
    this.apiUrl = get(BICTORYS_ENV.apiUrl).replace(/\/+$/, '');
    // Clé souvent collée depuis une messagerie : retours à la ligne, espaces, caractères invisibles ou tirets
    // typographiques. Une clé Bictorys n'en contient jamais : on les retire / normalise.
    this.apiKey = cleanKey(get(BICTORYS_ENV.apiKey));
    this.webhookSecret = get(BICTORYS_ENV.webhookSecret);
    this.privateKey = get(BICTORYS_ENV.privateKey);
    this.mode = get(BICTORYS_ENV.checkoutMode) === 'hosted' ? 'hosted' : 'card';
    this.refundApi = get(BICTORYS_ENV.refundApiEnabled) === 'true';

    const environment = (Object.keys(BICTORYS_URLS) as BictorysEnvironment[]).find((k) => BICTORYS_URLS[k] === this.apiUrl) ?? null;
    this.environment = environment;
    const missing = [BICTORYS_ENV.apiUrl, BICTORYS_ENV.apiKey, BICTORYS_ENV.webhookSecret].filter((k) => !get(k));
    if (missing.length > 0) this.problem = `Secrets manquants : ${missing.join(', ')}.`;
    else if (!environment) this.problem = `${BICTORYS_ENV.apiUrl} doit valoir ${BICTORYS_URLS.test} ou ${BICTORYS_URLS.live}.`;
    else if (!/^[\x21-\x7E]+$/.test(this.apiKey)) this.problem = 'La clé publique contient un caractère invalide (accent ou symbole) : recopiez-la directement depuis Bictorys.';
    else if (!this.apiKey.startsWith(KEY_PREFIX[environment])) this.problem = `La clé publique ne correspond pas à l'environnement ${environment} (préfixe attendu « ${KEY_PREFIX[environment]} »).`;
    else if (this.privateKey && !this.privateKey.startsWith(PRIVATE_PREFIX[environment])) this.problem = `La clé privée ne correspond pas à l'environnement ${environment}.`;
    else this.problem = null;
  }

  status(): AdapterReadiness {
    const configured = !!(this.apiUrl || this.apiKey || this.webhookSecret);
    return {
      configured,
      ready: this.problem === null,
      environment: this.environment,
      reason: this.problem ?? undefined,
      refundApi: this.problem === null && this.refundApi && !!this.privateKey,
    };
  }

  private secrets(): string[] {
    return [this.apiKey, this.webhookSecret, this.privateKey];
  }

  private async call(method: 'GET' | 'POST' | 'PUT', url: string, key: string, body?: string): Promise<{ kind: 'response'; status: number; text: string } | { kind: 'network'; error: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = { 'X-Api-Key': key, 'Content-Type': 'application/json', accept: 'application/json' };
      const res = await this.fetchImpl(url, { method, headers, body, signal: controller.signal });
      return { kind: 'response', status: res.status, text: await res.text() };
    } catch (err) {
      return { kind: 'network', error: scrub(err instanceof Error ? err.message : String(err), this.secrets()) };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Crée le paiement carte et renvoie l'adresse de la page de paiement sécurisée Bictorys. */
  async createCharge(req: ChargeRequest): Promise<ChargeResult> {
    if (this.problem) return { ok: false, retryable: false, error: this.problem };
    if (!Number.isSafeInteger(req.amount) || req.amount < MIN_AMOUNT) return { ok: false, retryable: false, error: `Montant invalide (minimum ${MIN_AMOUNT} FCFA).` };
    if (!isHttpsUrl(req.successRedirectUrl) || !isHttpsUrl(req.errorRedirectUrl)) return { ok: false, retryable: false, error: 'Adresses de retour invalides.' };
    if (!req.paymentReference) return { ok: false, retryable: false, error: 'Référence de paiement absente.' };

    const query = this.mode === 'card' ? '?payment_type=card&payment_category=card' : '';
    const url = `${this.apiUrl}/pay/v1/charges${query}`;
    const customerObject: Record<string, string> = { country: 'SN' };
    const name = (req.customer?.name ?? '').trim().slice(0, 100);
    if (name) customerObject.name = name;
    const phone = normalizeSenegalPhone(req.customer?.phone);
    if (phone) customerObject.phone = phone;
    const email = (req.customer?.email ?? '').trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) customerObject.email = email;
    const body = JSON.stringify({
      amount: req.amount,
      currency: 'XOF',
      country: 'SN',
      paymentReference: req.paymentReference,
      successRedirectUrl: req.successRedirectUrl,
      ErrorRedirectUrl: req.errorRedirectUrl,
      customerObject,
    });

    for (let attempt = 0; ; attempt++) {
      if (attempt > 0) await this.sleep(2 ** attempt * 1000);
      const res = await this.call('POST', url, this.apiKey, body);
      if (res.kind === 'network') return { ok: false, retryable: true, error: `Bictorys injoignable : ${res.error}` };
      // 403 HTML = pare-feu (WAF) : nouvel essai avec attente exponentielle.
      if (res.status === 403 && /forbidden|<html/i.test(res.text) && !/access right/i.test(res.text) && attempt < WAF_RETRIES) continue;
      if (res.status === 200 || res.status === 201) {
        let parsed: Record<string, unknown> | null = null;
        try { parsed = asRecord(JSON.parse(res.text)); } catch { parsed = null; }
        if (!parsed) return { ok: false, retryable: true, error: 'Réponse vide ou illisible de Bictorys.' };
        const transactionId = str(parsed.transactionId);
        const link = isHttpsUrl(parsed.link) ? parsed.link : (isHttpsUrl(parsed.redirectUrl) ? parsed.redirectUrl : null);
        if (!transactionId || !link) return { ok: false, retryable: false, error: 'Réponse Bictorys incomplète (transactionId ou lien absent).' };
        return { ok: true, transactionId, checkoutUrl: link };
      }
      const detail = scrub(res.text, this.secrets());
      if (res.status === 401) return { ok: false, retryable: false, error: `Clé API Bictorys refusée (401) : ${detail}` };
      if (res.status === 403) return { ok: false, retryable: false, error: `Accès refusé par Bictorys (403) : ${detail}` };
      if (res.status === 400) return { ok: false, retryable: false, error: `Requête refusée par Bictorys (400) : ${detail}` };
      return { ok: false, retryable: res.status >= 500 || res.status === 429, error: `Erreur Bictorys (${res.status}) : ${detail}` };
    }
  }

  /** Vérification ponctuelle du statut réel (jamais en boucle : voir le rapprochement). */
  async getStatus(transactionId: string): Promise<StatusResult> {
    if (this.problem) return { ok: false, retryable: false, error: this.problem };
    if (!/^[A-Za-z0-9-]{1,100}$/.test(transactionId)) return { ok: false, retryable: false, error: 'Identifiant de transaction invalide.' };
    const res = await this.call('GET', `${this.apiUrl}/pay/v1/transactions/${encodeURIComponent(transactionId)}/status`, this.apiKey);
    if (res.kind === 'network') return { ok: false, retryable: true, error: `Bictorys injoignable : ${res.error}` };
    if (res.status === 404) return { ok: true, status: 'not_found', raw: null };
    if (res.status !== 200) return { ok: false, retryable: res.status >= 500 || res.status === 403 || res.status === 429, error: `Statut Bictorys indisponible (${res.status}).` };
    let parsed: Record<string, unknown> | null = null;
    try { parsed = asRecord(JSON.parse(res.text)); } catch { parsed = null; }
    if (!parsed) return { ok: false, retryable: true, error: 'Réponse de statut vide ou illisible.' };
    const raw = str(parsed.status);
    return { ok: true, status: mapBictorysStatus(raw), raw };
  }

  /**
   * Vérifie l'authenticité d'un webhook AVANT toute lecture du contenu
   * (méthode 1 : HMAC horodaté ; méthode 2 : clé statique X-Secret-Key).
   */
  async verifyWebhook(rawBody: string, headers: Record<string, string>): Promise<WebhookCheck> {
    if (this.problem) return { valid: false, reason: 'not_configured' };
    const h: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = v;
    const signature = h['x-webhook-signature'];
    const timestamp = h['x-webhook-timestamp'];
    const secretKey = h['x-secret-key'];

    let method: 'hmac' | 'secret_key';
    if (signature && timestamp) {
      const ts = Number(timestamp);
      if (!/^\d+$/.test(timestamp) || Math.abs(this.now() - ts) > SIGNATURE_WINDOW_MS) return { valid: false, reason: 'timestamp' };
      const expected = await hmacHex(this.webhookSecret, `${timestamp}.${rawBody}`);
      if (!safeEqual(signature.toLowerCase(), expected)) return { valid: false, reason: 'signature' };
      method = 'hmac';
    } else if (secretKey) {
      if (!safeEqual(secretKey, this.webhookSecret)) return { valid: false, reason: 'secret_key' };
      method = 'secret_key';
    } else {
      return { valid: false, reason: 'unsigned' };
    }

    let payload: Record<string, unknown> | null = null;
    try { payload = asRecord(JSON.parse(rawBody)); } catch { payload = null; }
    if (!payload || !str(payload.id)) return { valid: true, method, event: null };
    const rawStatus = str(payload.status);
    return {
      valid: true,
      method,
      event: {
        id: String(payload.id).slice(0, 100),
        type: str(payload.type) ?? '',
        status: mapBictorysStatus(rawStatus),
        rawStatus,
        amount: toAmount(payload.amount),
        currency: str(payload.currency),
        paymentReference: str(payload.paymentReference),
        merchantReference: str(payload.merchantReference),
        merchantFees: toAmount(payload.merchantFees),
        paymentChannel: str(payload.paymentChannel)?.slice(0, 40) ?? null,
      },
    };
  }

  /** Remboursement TOTAL par l'API (éteint tant que BICTORYS_REFUND_API_ENABLED ≠ « true »). */
  async refund(transactionId: string): Promise<RefundResult> {
    const st = this.status();
    if (!st.ready) return { outcome: 'disabled', error: this.problem ?? 'Bictorys non configuré.' };
    if (!st.refundApi) return { outcome: 'disabled', error: 'Remboursement par API Bictorys non activé : à faire depuis le dashboard Bictorys.' };
    if (!/^[A-Za-z0-9-]{1,100}$/.test(transactionId)) return { outcome: 'rejected', error: 'Identifiant de transaction invalide.' };
    const res = await this.call('PUT', `${this.apiUrl}/pay/v1/transactions/${encodeURIComponent(transactionId)}/refund`, this.privateKey);
    if (res.kind === 'network') return { outcome: 'uncertain', error: `Bictorys injoignable : ${res.error}` };
    if (res.status >= 200 && res.status < 300) return { outcome: 'accepted' };
    const detail = scrub(res.text, this.secrets());
    if (res.status >= 500) return { outcome: 'uncertain', error: `Erreur Bictorys (${res.status}) : ${detail}` };
    return { outcome: 'rejected', error: `Remboursement refusé par Bictorys (${res.status}) : ${detail}` };
  }
}

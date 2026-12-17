// Ezial — adaptateur Orange Money « Cash-In » : versement de la part d'un vendeur vers son numéro Orange Money.
//
// Source : documentation officielle Orange Sonatel « Orange Money API » v1.1.0 (section « Cash In »), résumée dans
// docs/orange-money/cash-in.md. Le Cash-In crédite le portefeuille d'un client depuis le portefeuille d'un « partenaire »
// (compte payeur : numéro à 9 chiffres + code PIN chiffré avec la clé publique d'Orange).
//
//   Jeton      : POST /oauth/v1/token (mêmes identifiants que l'encaissement)
//   Clé        : GET  /api/account/v1/publicKeys (RSA, mise en cache, rechargée sur l'erreur 4003)
//   Versement  : POST {ORANGE_MONEY_CASHIN_PATH} (par défaut /api/eWallet/v1/cashins)
//   Statut     : GET  /api/eWallet/v1/transactions/{transactionId}/status  (source de vérité, ≤ 24 h)
//   Recherche  : GET  /api/eWallet/v1/transactions?reference=…&type=CASHIN
//
// ÉTEINT PAR DÉFAUT : l'adaptateur n'est « prêt » que si ORANGE_MONEY_PAYOUT_ENABLED = true ET que tous les secrets ci-dessous
// sont présents. Les versements restent en plus pilotés par payment_settings.payouts_enabled (éteint).
//
// Règles de sécurité (argent réel) :
//   * le code PIN du compte payeur ne vient QUE des secrets de la fonction Edge ; jamais journalisé, jamais dans une erreur ;
//   * plafond par versement (ORANGE_MONEY_PAYOUT_MAX_FCFA, 100 000 FCFA par défaut) vérifié ici, avant tout appel ;
//   * la référence envoyée à Orange est dérivée de la clé d'idempotence (SHA-256) : même versement = même référence ;
//   * jamais de nouvel envoi quand le résultat est incertain : « uncertain » est rapproché (statut / recherche), jamais renvoyé ;
//   * une réponse « acceptée » n'est PAS un succès : seul le statut interrogé auprès d'Orange le confirme ;
//   * aucun numéro de téléphone complet dans les journaux (masqué).
// TypeScript pur : `fetch` est injectable (aucun appel réseau en test).
import { constants, publicEncrypt } from 'node:crypto';
import type {
  AdapterStatus,
  BalanceResult,
  DisbursementAdapter,
  PaymentsEnvironment,
  PayoutRequest,
  PayoutResult,
  PayoutStatusResult,
} from './core.ts';
import { ORANGE_BASE_URLS, ORANGE_ENV, mapOrangeStatus } from './orange-money.ts';
import type { FetchLike } from './orange-money.ts';

/** Variables d'environnement propres au versement (valeurs à saisir dans Supabase → Edge Functions → Secrets). */
export const ORANGE_PAYOUT_ENV = {
  enabled: 'ORANGE_MONEY_PAYOUT_ENABLED',        // « true » pour allumer (extra sécurité en plus de payouts_enabled)
  msisdn: 'ORANGE_MONEY_PAYOUT_MSISDN',          // numéro du compte payeur, 9 chiffres
  pin: 'ORANGE_MONEY_PAYOUT_PIN',                // code PIN du compte payeur (SECRET)
  maxFcfa: 'ORANGE_MONEY_PAYOUT_MAX_FCFA',       // plafond par versement (défaut 100000)
  path: 'ORANGE_MONEY_CASHIN_PATH',              // défaut /api/eWallet/v1/cashins
  padding: 'ORANGE_MONEY_PIN_PADDING',           // « pkcs1 » (défaut) ou « oaep »
} as const;

export const DEFAULT_CASHIN_PATH = '/api/eWallet/v1/cashins';
export const DEFAULT_PAYOUT_MAX_FCFA = 100000;
const REQUEST_TIMEOUT_MS = 20000;
const TOKEN_REFRESH_MARGIN_MS = 60000;

interface PayoutConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  msisdn: string;
  pin: string;
  maxFcfa: number;
  path: string;
  padding: 'pkcs1' | 'oaep';
}

type Call =
  | { kind: 'response'; status: number; body: unknown; code: string | null; detail: string }
  | { kind: 'network'; error: string };

function maskDigits(text: string): string {
  return text.replace(/\d{7,}/g, (m) => m.slice(0, 3) + '•••' + m.slice(-2));
}

/** Numéro Orange Money sénégalais à 9 chiffres (7XXXXXXXX), ou null. Accepte +221…, 00221…, espaces. */
export function normalizeSnMsisdn(phone: string): string | null {
  let d = String(phone ?? '').replace(/[^\d]/g, '');
  if (d.startsWith('00221')) d = d.slice(5);
  else if (d.startsWith('221') && d.length === 12) d = d.slice(3);
  return /^7[0-9]{8}$/.test(d) ? d : null;
}

/** Référence envoyée à Orange : déterministe à partir de la clé d'idempotence, 44 caractères (limite Orange : 50). */
export async function payoutReference(idempotencyKey: string): Promise<string> {
  const data = new TextEncoder().encode(idempotencyKey);
  const hash = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  return 'ezp-' + hex.slice(0, 40);
}

/** Met la clé publique (PEM ou base64 brut) au format PEM « SPKI ». */
export function toPublicKeyPem(raw: string): string {
  const body = raw.replace(/-----BEGIN [A-Z ]+-----/g, '').replace(/-----END [A-Z ]+-----/g, '').replace(/\s+/g, '');
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

/** Cherche la clé dans la réponse d'Orange (champ « publicKey », « key », … ou liste). */
export function extractPublicKey(body: unknown): string | null {
  const pick = (o: unknown): string | null => {
    if (typeof o === 'string' && o.replace(/\s/g, '').length > 200) return o;
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      const r = o as Record<string, unknown>;
      for (const k of ['publicKey', 'public_key', 'key', 'value', 'pem', 'certificate']) {
        const v = pick(r[k]);
        if (v) return v;
      }
    }
    return null;
  };
  if (Array.isArray(body)) {
    for (const item of body) { const v = pick(item); if (v) return v; }
    return null;
  }
  return pick(body);
}

/** PIN chiffré (RSA) puis encodé en Base64 : 344 caractères pour une clé de 2048 bits. */
export function encryptPin(pin: string, publicKeyRaw: string, padding: 'pkcs1' | 'oaep' = 'pkcs1'): string {
  // La clé est passée en PEM (texte) et non en objet createPublicKey : dans l'exécution des fonctions Supabase (Deno),
  // createPublicKey échoue sur la clé d'Orange (« Invalid key type »), alors que le PEM direct fonctionne (vérifié le 17 déc. 2026).
  const key = toPublicKeyPem(publicKeyRaw);
  const encrypted = publicEncrypt(
    padding === 'oaep'
      ? { key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha1' }
      : { key, padding: constants.RSA_PKCS1_PADDING },
    new TextEncoder().encode(pin),
  );
  return encrypted.toString('base64');
}

export class OrangeMoneyDisbursement implements DisbursementAdapter {
  provider = 'orange_money' as const;
  environment: PaymentsEnvironment;
  private config: PayoutConfig | null;
  private missing: string[];
  private fetchImpl: FetchLike;
  private now: () => number;
  private token: { value: string; expiresAt: number } | null = null;
  private publicKey: string | null = null;

  constructor(environment: PaymentsEnvironment, env: Record<string, string | undefined> = {}, fetchImpl?: FetchLike, now: () => number = Date.now) {
    this.environment = environment;
    this.fetchImpl = fetchImpl ?? ((url, init) => fetch(url, init));
    this.now = now;
    const get = (k: string) => (env[k] ?? '').trim();
    const missing: string[] = [];
    if (get(ORANGE_PAYOUT_ENV.enabled).toLowerCase() !== 'true') missing.push(`${ORANGE_PAYOUT_ENV.enabled} = true`);
    const clientId = get(ORANGE_ENV.clientId);
    const clientSecret = get(ORANGE_ENV.clientSecret);
    const msisdn = get(ORANGE_PAYOUT_ENV.msisdn);
    const pin = get(ORANGE_PAYOUT_ENV.pin);
    const maxRaw = get(ORANGE_PAYOUT_ENV.maxFcfa);
    const maxFcfa = maxRaw ? Number(maxRaw) : DEFAULT_PAYOUT_MAX_FCFA;
    const path = get(ORANGE_PAYOUT_ENV.path) || DEFAULT_CASHIN_PATH;
    const padding = get(ORANGE_PAYOUT_ENV.padding).toLowerCase() === 'oaep' ? 'oaep' : 'pkcs1';
    if (!clientId) missing.push(ORANGE_ENV.clientId);
    if (!clientSecret) missing.push(ORANGE_ENV.clientSecret);
    if (!/^\d{9}$/.test(msisdn)) missing.push(`${ORANGE_PAYOUT_ENV.msisdn} (9 chiffres)`);
    if (!/^\d{4}$/.test(pin)) missing.push(`${ORANGE_PAYOUT_ENV.pin} (4 chiffres)`);
    if (!Number.isInteger(maxFcfa) || maxFcfa <= 0) missing.push(`${ORANGE_PAYOUT_ENV.maxFcfa} (entier positif)`);
    if (!/^\/[A-Za-z0-9/_\-.]+$/.test(path)) missing.push(`${ORANGE_PAYOUT_ENV.path} (chemin commençant par /)`);
    this.missing = missing;
    this.config = missing.length > 0 ? null : { baseUrl: ORANGE_BASE_URLS[environment], clientId, clientSecret, msisdn, pin, maxFcfa, path, padding };
  }

  status(): AdapterStatus {
    if (!this.config) {
      return { configured: false, ready: false, reason: `Orange Money (versement) : configuration incomplète ou éteinte (${this.missing.join(', ')}).` };
    }
    return { configured: true, ready: true };
  }

  /**
   * Le chemin du solde du compte payeur n'est pas dans la documentation reçue : aucun solde lu. Orange refuse le versement
   * (erreur 2020 « solde insuffisant ») si les fonds manquent : ce refus est certain, rien n'est envoyé.
   */
  getBalance(): Promise<BalanceResult> {
    if (!this.config) return Promise.resolve({ ok: false, error: this.status().reason ?? 'Versement Orange Money non configuré.' });
    return Promise.resolve({ ok: true, available: null });
  }

  // ── Requêtes ────────────────────────────────────────────────────────────
  private async raw(method: string, path: string, headers: Record<string, string>, body?: string): Promise<Call> {
    const cfg = this.config as PayoutConfig;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    try {
      const res = await this.fetchImpl(cfg.baseUrl + path, { method, headers, body, signal: controller?.signal });
      const text = await res.text();
      let parsed: unknown = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
      const p = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed as Record<string, unknown> : {};
      const code = p.code !== undefined && p.code !== null ? String(p.code) : null;
      const detail = maskDigits(String(p.detail ?? p.title ?? p.description ?? '')).slice(0, 200);
      return { kind: 'response', status: res.status, body: parsed, code, detail };
    } catch (err) {
      return { kind: 'network', error: maskDigits(err instanceof Error ? err.message : String(err)).slice(0, 200) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async getToken(force = false): Promise<string | { error: string }> {
    const cfg = this.config as PayoutConfig;
    if (!force && this.token && this.token.expiresAt - TOKEN_REFRESH_MARGIN_MS > this.now()) return this.token.value;
    const form = new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: 'client_credentials' }).toString();
    const r = await this.raw('POST', '/oauth/v1/token', { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, form);
    if (r.kind === 'network') return { error: `jeton : ${r.error}` };
    const b = (r.body ?? {}) as { access_token?: unknown; expires_in?: unknown };
    if (r.status !== 200 || typeof b.access_token !== 'string' || !b.access_token) return { error: `jeton refusé (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''})` };
    const ttl = Number(b.expires_in);
    this.token = { value: b.access_token, expiresAt: this.now() + (Number.isFinite(ttl) && ttl > 0 ? ttl * 1000 : 300000) };
    return this.token.value;
  }

  private async getPublicKey(force = false): Promise<string | { error: string }> {
    if (!force && this.publicKey) return this.publicKey;
    const r = await this.authed('GET', '/api/account/v1/publicKeys');
    if (r.kind !== 'response') return { error: r.kind === 'network' ? `clé publique : ${r.error}` : 'clé publique : jeton refusé' };
    if (r.status !== 200) return { error: `clé publique refusée (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''})` };
    const key = extractPublicKey(r.body);
    if (!key) return { error: 'clé publique illisible dans la réponse d’Orange' };
    this.publicKey = key;
    return key;
  }

  /** Requête authentifiée ; un 401 renouvelle le jeton une fois. Renvoie « token » si le jeton n'a pas pu être obtenu. */
  private async authed(method: string, path: string, body?: unknown): Promise<Call | { kind: 'token'; error: string }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.getToken(attempt > 0);
      if (typeof token !== 'string') return { kind: 'token', error: token.error };
      const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const r = await this.raw(method, path, headers, body === undefined ? undefined : JSON.stringify(body));
      if (r.kind === 'response' && r.status === 401 && attempt === 0) { this.token = null; continue; }
      return r;
    }
    return { kind: 'token', error: 'jeton refusé' };
  }

  // ── Versement ───────────────────────────────────────────────────────────
  async sendPayout(req: PayoutRequest): Promise<PayoutResult> {
    if (!this.config) return { outcome: 'retryable_before_send', error: this.status().reason ?? 'Versement Orange Money non configuré.' };
    const cfg = this.config;
    // Contrôles locaux : rien n'est envoyé.
    if (!Number.isInteger(req.amount) || req.amount <= 0) return { outcome: 'rejected', error: 'Montant de versement invalide.' };
    if (req.amount > cfg.maxFcfa) return { outcome: 'rejected', error: `Montant au-dessus du plafond de versement (${cfg.maxFcfa} FCFA).` };
    const to = normalizeSnMsisdn(req.recipientPhone);
    if (!to) return { outcome: 'rejected', error: 'Numéro Orange Money du vendeur invalide (9 chiffres commençant par 7).' };
    if (to === cfg.msisdn) return { outcome: 'rejected', error: 'Le bénéficiaire est le compte payeur.' };
    const reference = await payoutReference(req.idempotencyKey);

    // Jusqu'à deux essais, uniquement quand Orange dit CERTAINEMENT n'avoir rien traité (clé révoquée 4003).
    for (let attempt = 0; attempt < 2; attempt++) {
      const key = await this.getPublicKey(attempt > 0);
      if (typeof key !== 'string') return { outcome: 'retryable_before_send', error: key.error };
      let encryptedPinCode: string;
      try {
        encryptedPinCode = encryptPin(cfg.pin, key, cfg.padding);
      } catch {
        return { outcome: 'retryable_before_send', error: 'Chiffrement du code PIN impossible (clé publique inattendue).' };
      }
      const body = {
        partner: { idType: 'MSISDN', id: cfg.msisdn, encryptedPinCode },
        customer: { idType: 'MSISDN', id: to },
        amount: { value: req.amount, unit: 'XOF' },
        reference,
        receiveNotification: true,
        metadata: { senderFirstName: 'Ezial', senderLastName: 'Marketplace' },
      };
      const r = await this.authed('POST', cfg.path, body);
      if (r.kind === 'token') return { outcome: 'retryable_before_send', error: r.error };
      // Réseau, délai dépassé : l'argent a pu partir.
      if (r.kind === 'network') return { outcome: 'uncertain', error: `réseau : ${r.error}` };

      if (r.status === 200 || r.status === 201) {
        const b = (r.body && typeof r.body === 'object' ? r.body : {}) as { status?: unknown; transactionId?: unknown; reference?: unknown; description?: unknown };
        const st = mapOrangeStatus(b.status);
        if (st === 'failed' || st === 'cancelled') return { outcome: 'rejected', error: `Versement refusé par Orange Money (${String(b.status)}${b.description ? ` : ${maskDigits(String(b.description)).slice(0, 120)}` : ''}).` };
        if (st === 'confirmed' || st === 'pending') {
          const ref = typeof b.transactionId === 'string' && b.transactionId ? b.transactionId : reference;
          return { outcome: 'accepted', providerReference: ref };
        }
        return { outcome: 'uncertain', error: 'Réponse Orange Money illisible après l’envoi.' };
      }
      // Clé publique révoquée : Orange n'a rien traité, on recharge la clé une fois.
      if (r.code === '4003' && attempt === 0) { this.publicKey = null; continue; }
      if (r.code === '4003') return { outcome: 'retryable_before_send', error: 'Clé publique Orange refusée (4003).' };
      // Erreurs d'accès ou de disponibilité : rien n'a été traité, on réessaiera plus tard.
      if ([401, 403, 404, 405, 429].includes(r.status) || ((r.status === 502 || r.status === 503) && ['1', '2', '5'].includes(r.code ?? ''))) {
        return { outcome: 'retryable_before_send', error: `Versement non traité par Orange Money (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''}${r.detail ? ` : ${r.detail}` : ''}).` };
      }
      // Code 51 : « en attente, ne pas réessayer » ; autre erreur 5xx : le résultat est incertain.
      if (r.status >= 500) return { outcome: 'uncertain', error: `Orange Money : réponse incertaine (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''}). Vérification nécessaire, ne pas renvoyer.` };
      // 400 : refus métier ou validation (solde, numéro inexistant, opération non autorisée…) : refus certain.
      return { outcome: 'rejected', error: `Versement refusé par Orange Money (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''}${r.detail ? ` : ${r.detail}` : ''}).` };
    }
    return { outcome: 'retryable_before_send', error: 'Versement non traité par Orange Money.' };
  }

  // ── Vérification ────────────────────────────────────────────────────────
  async getPayoutStatus(req: { providerReference: string | null; idempotencyKey: string }): Promise<PayoutStatusResult> {
    if (!this.config) return { error: this.status().reason ?? 'Versement Orange Money non configuré.' };
    const map = (s: unknown): 'succeeded' | 'failed' | 'pending' => {
      const m = mapOrangeStatus(s);
      return m === 'confirmed' ? 'succeeded' : (m === 'failed' || m === 'cancelled') ? 'failed' : 'pending';
    };
    // 1. Par identifiant de transaction Orange (source de vérité).
    if (req.providerReference && /^[A-Za-z0-9.]{10,30}$/.test(req.providerReference) && !req.providerReference.startsWith('ezp-')) {
      const r = await this.authed('GET', `/api/eWallet/v1/transactions/${encodeURIComponent(req.providerReference)}/status`);
      if (r.kind === 'token') return { error: r.error };
      if (r.kind === 'network') return { error: `réseau : ${r.error}` };
      if (r.status === 200) {
        const status = (r.body as { status?: unknown } | null)?.status;
        if (status === undefined) return { error: 'Statut Orange Money illisible.' };
        return { status: map(status), providerReference: req.providerReference };
      }
      if (r.status !== 404) return { error: `statut refusé (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''})` };
    }
    // 2. Par référence (versement dont on n'a pas reçu l'identifiant : réponse perdue, délai dépassé).
    const reference = await payoutReference(req.idempotencyKey);
    const q = new URLSearchParams({ reference, type: 'CASHIN', size: '50' }).toString();
    const r = await this.authed('GET', `/api/eWallet/v1/transactions?${q}`);
    if (r.kind === 'token') return { error: r.error };
    if (r.kind === 'network') return { error: `réseau : ${r.error}` };
    if (r.status !== 200) return { error: `recherche refusée (HTTP ${r.status}${r.code ? `, code ${r.code}` : ''})` };
    const raw = r.body;
    const list: Array<{ reference?: string; status?: string; transactionId?: string }> = Array.isArray(raw)
      ? raw
      : (raw && typeof raw === 'object' ? ((raw as Record<string, unknown>).content ?? (raw as Record<string, unknown>).data ?? (raw as Record<string, unknown>).transactions ?? []) as never : []);
    const mine = (Array.isArray(list) ? list : []).filter((t) => t.reference === reference);
    if (mine.length === 0) return { status: 'not_found' };
    const success = mine.find((t) => map(t.status) === 'succeeded');
    if (success) return { status: 'succeeded', providerReference: success.transactionId };
    const pending = mine.find((t) => map(t.status) === 'pending');
    if (pending) return { status: 'pending', providerReference: pending.transactionId };
    return { status: 'failed', providerReference: mine[0].transactionId };
  }
}

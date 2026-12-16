// Ezial — adaptateur Wave « Payout » : versement aux vendeurs, fournisseurs et livreurs depuis le portefeuille Wave Business d'Ezial.
//
// Source : documentation officielle « Payout API — Wave Payout API » (docs.wave.com/payout, lue le 14 déc. 2026).
//
//   Versement   : POST /v1/payout             en-tête Idempotency-Key OBLIGATOIRE (≤ 255 caractères)
//                 corps { currency, receive_amount (chaîne, entier), mobile (E.164), client_reference?, payment_reason? (≤ 40) }
//                 réponse : objet Payout { id « pt-… », status processing|succeeded|failed|reversed, fee, payout_error? }
//                 ou erreur de premier niveau { code, message } (aucun objet créé).
//   Lecture     : GET  /v1/payout/:id
//   Recherche   : GET  /v1/payouts/search?client_reference=…   → { result: [payout, …] } (vide si aucun)
//   Reversement : POST /v1/payout/:id/reverse   (idempotent ; 200 sans corps ; fenêtre de 3 jours à partir du timestamp ;
//                 erreurs insufficient-funds, payout-reversal-time-limit-exceeded, payout-reversal-account-terminated, not-found)
//   Signature   : optionnelle, « Wave-Signature: t={secondes},v1={hex} », HMAC-SHA256(secret, String(t) + corps brut) ; GET : t seul.
//
// Garanties de la documentation utilisées ici :
//   * même Idempotency-Key ⇒ jamais deux transferts ; 408 / 429 / 5xx / réseau = état INCONNU, à marquer « en attente »
//     et à rejouer avec la MÊME clé (jamais « échoué ») ;
//   * idempotency-mismatch = la clé a déjà servi avec un autre contenu : quelque chose existe peut-être, jamais conclu en échec ;
//   * les autres erreurs (validation, solde, limites du bénéficiaire) sont définitives pour cette demande.
//
// ÉTEINT PAR DÉFAUT : « prêt » seulement si WAVE_PAYOUT_ENABLED = true ET WAVE_PAYOUT_API_KEY présente et du bon mode
// (wave_sn_prod_… en production, wave_sn_test_… sinon). Les interrupteurs de la base (payment_settings.wave_payouts_enabled,
// driver_withdrawals_enabled, supplier_automation_settings.wave_payouts_enabled) restent la seconde serrure.
// NON DOCUMENTÉ dans les documents reçus (donc non utilisé) : API de solde, webhooks de versement, aggregated merchants.
// TypeScript pur : WebCrypto et `fetch` injectable (aucun appel réseau en test). Aucun secret ni numéro complet dans une erreur.
import type {
  AdapterStatus,
  BalanceResult,
  DisbursementAdapter,
  PaymentsEnvironment,
  PayoutRequest,
  PayoutResult,
  PayoutStatusResult,
  ReversalResult,
} from './core.ts';
import type { FetchLike } from './orange-money.ts';

export const WAVE_PAYOUT_BASE_URL = 'https://api.wave.com';

export const WAVE_PAYOUT_ENV = {
  enabled: 'WAVE_PAYOUT_ENABLED',             // « true » pour allumer
  apiKey: 'WAVE_PAYOUT_API_KEY',              // clé ayant accès à la Payout API (SECRET)
  signingSecret: 'WAVE_PAYOUT_SIGNING_SECRET', // facultatif : secret de signature des requêtes (wave_sn_AKS_…)
} as const;

const KEY_PREFIX: Record<PaymentsEnvironment, string> = { production: 'wave_sn_prod_', sandbox: 'wave_sn_test_' };
const REQUEST_TIMEOUT_MS = 20000;
const PAYOUT_ID = /^pt-[A-Za-z0-9]{1,17}$/;
const E164_SN = /^\+221\d{9}$/;

/** Codes d'erreur de la documentation pour lesquels Wave recommande de réessayer avec la même clé. */
const TRANSIENT_CODES = new Set(['internal-server-error', 'service-unavailable', 'too-many-requests']);
/** Codes d'authentification / autorisation : rien n'a été créé, configuration à corriger. */
const AUTH_CODES = new Set([
  'missing-auth-header', 'invalid-auth', 'api-key-not-provided', 'no-matching-api-key', 'api-key-revoked', 'missing-signature',
  'invalid-signature-format', 'invalid-signature', 'invalid-signature-timestamp', 'expired-signature-timestamp', 'invalid-wallet',
  'disabled-wallet', 'ip-not-allowed',
]);

export interface WavePayout {
  id: string;
  status: string | null;
  receiveAmount: string | null;
  fee: string | null;
  mobile: string | null;
  clientReference: string | null;
  errorCode: string | null;
}

type Call =
  | { kind: 'response'; status: number; body: unknown; code: string | null }
  | { kind: 'network'; error: string };

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
}
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function parsePayout(raw: unknown): WavePayout | null {
  const r = asRecord(raw);
  if (!r || typeof r.id !== 'string' || !PAYOUT_ID.test(r.id)) return null;
  const err = asRecord(r.payout_error);
  return {
    id: r.id,
    status: str(r.status),
    receiveAmount: str(r.receive_amount),
    fee: str(r.fee),
    mobile: str(r.mobile),
    clientReference: str(r.client_reference),
    errorCode: err ? str(err.error_code) : null,
  };
}

/** Code d'erreur de premier niveau : « code » (doc. générale) ou « error_code » / « error » (exemples de la doc. Payout). */
function topLevelCode(body: unknown): string | null {
  const r = asRecord(body);
  if (!r) return null;
  const nested = asRecord(r.error);
  for (const v of [r.code, r.error_code, typeof r.error === 'string' ? r.error : null, nested?.code]) {
    if (typeof v === 'string' && v) return v.slice(0, 60);
  }
  return null;
}

/** Montant Wave (chaîne d'entier sans zéro initial) → nombre, sinon null. */
export function parseWaveAmount(v: string | null): number | null {
  if (v === null || !/^(0|[1-9]\d{0,14})$/.test(v)) return null;
  return Number(v);
}

/** Numéro mobile sénégalais au format E.164 (+221XXXXXXXXX), sinon null. */
export function toE164Sn(phone: string | null | undefined): string | null {
  let d = String(phone ?? '').replace(/[\s.\-()/]/g, '');
  if (d.startsWith('00221')) d = '+' + d.slice(2);
  else if (/^221\d{9}$/.test(d)) d = '+' + d;
  else if (/^7\d{8}$/.test(d)) d = '+221' + d;
  return E164_SN.test(d) ? d : null;
}

/** Statut Ezial d'un versement Wave (processing → en cours ; reversed → reversé, jamais « réussi »). */
export function mapWavePayoutStatus(status: string | null): 'succeeded' | 'failed' | 'pending' | 'reversed' | null {
  if (status === 'succeeded') return 'succeeded';
  if (status === 'failed') return 'failed';
  if (status === 'processing') return 'pending';
  if (status === 'reversed') return 'reversed';
  return null;
}

export class WaveDisbursement implements DisbursementAdapter {
  provider = 'wave' as const;
  environment: PaymentsEnvironment;
  /** Wave garantit qu'une même clé d'idempotence ne transfère jamais deux fois : un envoi introuvable peut être rejoué avec la même clé. */
  idempotentRetry = true;
  private apiKey: string | null = null;
  private signingSecret: string | null = null;
  private problem: string | null = null;
  private fetchImpl: FetchLike;
  private now: () => number;

  constructor(environment: PaymentsEnvironment, env: Record<string, string | undefined> = {}, fetchImpl?: FetchLike, now: () => number = Date.now) {
    this.environment = environment;
    this.fetchImpl = fetchImpl ?? ((url, init) => fetch(url, init));
    this.now = now;
    const get = (k: string) => (env[k] ?? '').trim();
    const apiKey = get(WAVE_PAYOUT_ENV.apiKey);
    if (get(WAVE_PAYOUT_ENV.enabled) !== 'true') {
      this.problem = `Wave versements : éteint (${WAVE_PAYOUT_ENV.enabled} différent de « true »).`;
    } else if (!apiKey) {
      this.problem = `Wave versements : configuration incomplète (${WAVE_PAYOUT_ENV.apiKey}).`;
    } else if (!apiKey.startsWith(KEY_PREFIX[environment])) {
      this.problem = `Wave versements : ${WAVE_PAYOUT_ENV.apiKey} ne correspond pas au mode ${environment === 'production' ? 'production' : 'test'}.`;
    } else {
      this.apiKey = apiKey;
      this.signingSecret = get(WAVE_PAYOUT_ENV.signingSecret) || null;
    }
  }

  status(): AdapterStatus {
    return this.apiKey ? { configured: true, ready: true } : { configured: false, ready: false, reason: this.problem ?? 'Wave versements non configurés.' };
  }

  private scrub(text: string): string {
    let out = text;
    for (const s of [this.apiKey, this.signingSecret]) if (s) out = out.split(s).join('•••');
    return out.replace(/wave_sn_[A-Za-z0-9_]+/g, '•••').replace(/\d{7,}/g, (m) => m.slice(0, 3) + '•••' + m.slice(-2)).slice(0, 200);
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<Call> {
    const rawBody = body === undefined ? '' : JSON.stringify(body);
    const headers: Record<string, string> = { Authorization: `Bearer ${this.apiKey}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    try {
      if (this.signingSecret) {
        const t = Math.floor(this.now() / 1000);
        headers['Wave-Signature'] = `t=${t},v1=${await hmacHex(this.signingSecret, String(t) + rawBody)}`;
      }
      const res = await this.fetchImpl(WAVE_PAYOUT_BASE_URL + path, { method, headers, body: body === undefined ? undefined : rawBody, signal: controller?.signal });
      const text = await res.text();
      let parsed: unknown = null;
      try { parsed = text ? JSON.parse(text) : null; } catch { parsed = null; }
      return { kind: 'response', status: res.status, body: parsed, code: topLevelCode(parsed) };
    } catch (err) {
      return { kind: 'network', error: this.scrub(err instanceof Error ? err.message : String(err)) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Aucune API de solde dans la documentation reçue : solde inconnu (le refus « insufficient-funds » de Wave fait foi). */
  getBalance(): Promise<BalanceResult> {
    return Promise.resolve(this.apiKey ? { ok: true, available: null } : { ok: false, error: this.problem ?? 'Wave versements non configurés.' });
  }

  async sendPayout(req: PayoutRequest): Promise<PayoutResult> {
    if (!this.apiKey) return { outcome: 'retryable_before_send', error: this.problem ?? 'Wave versements non configurés.' };
    if (!Number.isSafeInteger(req.amount) || req.amount <= 0) return { outcome: 'rejected', error: 'Montant invalide.' };
    const mobile = toE164Sn(req.recipientPhone);
    if (!mobile) return { outcome: 'rejected', error: 'Numéro de réception invalide.' };
    if (!req.idempotencyKey || req.idempotencyKey.length > 255) return { outcome: 'rejected', error: 'Clé d’idempotence invalide.' };

    const r = await this.call('POST', '/v1/payout', {
      currency: 'XOF',
      receive_amount: String(req.amount),
      mobile,
      client_reference: req.idempotencyKey,           // permet la recherche après une réponse perdue
      payment_reason: (req.reason ?? 'Versement Ezial').slice(0, 40),
    }, req.idempotencyKey);

    if (r.kind === 'network') return { outcome: 'uncertain', error: `réseau : ${r.error}` };
    if (r.status === 200 || r.status === 201) {
      const p = parsePayout(r.body);
      if (!p) return { outcome: 'uncertain', error: 'Réponse Wave illisible.' };
      if (p.clientReference !== null && p.clientReference !== req.idempotencyKey) return { outcome: 'uncertain', error: 'Réponse Wave d’une autre référence.' };
      if (p.receiveAmount !== null && parseWaveAmount(p.receiveAmount) !== req.amount) return { outcome: 'uncertain', error: 'Montant Wave différent de la demande.' };
      const st = mapWavePayoutStatus(p.status);
      if (st === 'failed') return { outcome: 'rejected', error: `Wave : ${p.errorCode ?? 'échec'}`, providerReference: p.id, code: p.errorCode };
      if (st === 'succeeded' || st === 'pending') return { outcome: 'accepted', providerReference: p.id, fee: parseWaveAmount(p.fee) };
      return { outcome: 'uncertain', error: `Statut Wave inattendu (${p.status ?? 'absent'}).`, providerReference: p.id };
    }
    const code = r.code;
    const label = `HTTP ${r.status}${code ? `, ${code}` : ''}`;
    if (r.status === 408 || r.status === 409 || r.status === 429 || r.status >= 500 || (code && TRANSIENT_CODES.has(code)) || code === 'idempotency-mismatch') {
      // Rien n'est conclu : la demande a pu être exécutée. Vérification puis rejeu avec la MÊME clé.
      return { outcome: 'uncertain', error: `Wave : ${label}` };
    }
    if (r.status === 401 || r.status === 403 || (code && AUTH_CODES.has(code))) {
      return { outcome: 'retryable_before_send', error: `Wave : accès refusé (${label}).` };
    }
    return { outcome: 'rejected', error: `Wave : ${label}`, code };
  }

  async getPayoutStatus(req: { providerReference: string | null; idempotencyKey: string }): Promise<PayoutStatusResult> {
    if (!this.apiKey) return { error: this.problem ?? 'Wave versements non configurés.' };
    if (req.providerReference) {
      if (!PAYOUT_ID.test(req.providerReference)) return { error: 'Référence Wave invalide.' };
      const r = await this.call('GET', `/v1/payout/${req.providerReference}`);
      if (r.kind === 'network') return { error: `réseau : ${r.error}` };
      // 404 sur un identifiant reçu de Wave : anomalie, jamais « introuvable » (qui autoriserait un rejeu).
      if (r.status !== 200) return { error: `lecture Wave refusée (HTTP ${r.status}${r.code ? `, ${r.code}` : ''})` };
      const p = parsePayout(r.body);
      const st = p && p.id === req.providerReference ? mapWavePayoutStatus(p.status) : null;
      if (!p || !st) return { error: 'Réponse Wave illisible.' };
      return { status: st, providerReference: p.id, fee: parseWaveAmount(p.fee), code: p.errorCode };
    }
    const r = await this.call('GET', `/v1/payouts/search?client_reference=${encodeURIComponent(req.idempotencyKey)}`);
    if (r.kind === 'network') return { error: `réseau : ${r.error}` };
    if (r.status !== 200) return { error: `recherche Wave refusée (HTTP ${r.status}${r.code ? `, ${r.code}` : ''})` };
    const list = asRecord(r.body)?.result;
    if (!Array.isArray(list)) return { error: 'Réponse de recherche Wave illisible.' };
    const found = list.map(parsePayout).filter((p): p is WavePayout => p !== null && p.clientReference === req.idempotencyKey);
    if (found.length === 0) return { status: 'not_found' };
    const live = found.filter((p) => p.status !== 'failed');
    if (live.length > 1) return { error: 'Plusieurs versements Wave pour la même référence : vérification manuelle.' };
    const p = live[0] ?? found[0];
    const st = mapWavePayoutStatus(p.status);
    if (!st) return { error: 'Statut Wave inattendu.' };
    return { status: st, providerReference: p.id, fee: parseWaveAmount(p.fee), code: p.errorCode };
  }

  /** Reversement (jamais garanti) : 200 = reversé ; erreurs définitives documentées = échec ; le reste = incertain. */
  async reversePayout(providerReference: string): Promise<ReversalResult> {
    if (!this.apiKey) return { outcome: 'uncertain', error: this.problem ?? 'Wave versements non configurés.' };
    if (!PAYOUT_ID.test(providerReference)) return { outcome: 'failed', error: 'Référence Wave invalide.' };
    const r = await this.call('POST', `/v1/payout/${providerReference}/reverse`, undefined, `reverse-${providerReference}`);
    if (r.kind === 'network') return { outcome: 'uncertain', error: `réseau : ${r.error}` };
    if (r.status === 200) return { outcome: 'reversed' };
    if (r.status === 408 || r.status === 429 || r.status >= 500) return { outcome: 'uncertain', error: `Wave : HTTP ${r.status}` };
    return { outcome: 'failed', error: `Wave : HTTP ${r.status}${r.code ? `, ${r.code}` : ''}`, code: r.code };
  }
}

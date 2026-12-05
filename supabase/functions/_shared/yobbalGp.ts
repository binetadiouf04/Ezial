// Yóbbal Pro — API GP (docs/yobbal-gp-api.md). Code pur, testable avec node (yobbalGp.test.mjs).
// Rien n'est inventé : seuls les champs documentés sont lus ; le libellé affiché est statusName tel que fourni.

export const YOBBAL_GP_ORIGIN = 'https://api.pro.yobbal.com';

export interface YobbalStatus { code: string; name: string; position: number | null; terminal: boolean; at: string | null }
export interface YobbalParcel {
  parcelId: string; reference: string; createdAt: string | null; departureDate: string | null;
  departureCity: string | null; departureCountry: string | null; destinationCity: string | null; destinationCountry: string | null;
  currentStatus: YobbalStatus | null; statuses: YobbalStatus[];
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

function parseStatus(v: unknown): YobbalStatus | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  const name = str(s.statusName);
  if (!name) return null;
  return { code: str(s.statusCode) ?? '', name, position: Number.isFinite(Number(s.statusPosition)) ? Number(s.statusPosition) : null,
    terminal: s.statusIsTerminal === true, at: str(s.createdAt) };
}

export function parseParcel(v: unknown): YobbalParcel | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  const parcelId = str(p.parcelId); const reference = str(p.reference);
  if (!parcelId || !reference) return null;
  return {
    parcelId, reference, createdAt: str(p.createdAt), departureDate: str(p.departureDate),
    departureCity: str(p.departureCity), departureCountry: str(p.departureCountry),
    destinationCity: str(p.destinationCity), destinationCountry: str(p.destinationCountry),
    currentStatus: parseStatus(p.currentStatus),
    statuses: Array.isArray(p.statuses) ? (p.statuses.map(parseStatus).filter(Boolean) as YobbalStatus[]) : [],
  };
}

/** Message en français pour une erreur Yóbbal (enveloppe { code, status: "error", requestId, error: { code, message } }). */
export function yobbalErrorMessage(httpStatus: number, body: unknown): { message: string; code: string | null; requestId: string | null; retryable: boolean } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const err = (b.error && typeof b.error === 'object' ? b.error : {}) as Record<string, unknown>;
  const code = str(err.code); const requestId = str(b.requestId);
  const messages: Record<string, string> = {
    INVALID_PARCEL_ID: 'Identifiant d’envoi Yóbbal invalide.',
    INVALID_API_KEY: 'Clé Yóbbal GP refusée (absente, révoquée ou non GP).',
    MERCHANT_UNAVAILABLE: 'Le compte entreprise Yóbbal n’est pas actif.',
    MODULE_ACCESS_REQUIRED: 'Le module GP n’est pas actif pour le compte Yóbbal.',
    GP_ACCOUNT_NOT_LINKED: 'Le compte Yóbbal Pro n’est relié à aucun client GP : contactez l’équipe Yóbbal.',
    PARCEL_NOT_FOUND: 'Envoi Yóbbal introuvable.',
    RATE_LIMIT_EXCEEDED: 'Trop de demandes de suivi en même temps : réessayez dans une minute.',
    GP_UNAVAILABLE: 'Le suivi Yóbbal est momentanément indisponible : réessayez plus tard.',
  };
  const message = (code && messages[code]) || (httpStatus === 429 ? messages.RATE_LIMIT_EXCEEDED : httpStatus >= 500 ? messages.GP_UNAVAILABLE : 'Suivi Yóbbal indisponible.');
  return { message, code, requestId, retryable: httpStatus === 429 || httpStatus >= 500 };
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

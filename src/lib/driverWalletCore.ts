// Ezial Livreur — gains et retraits : lecture de la réponse de driver_wallet() et libellés (code pur, testé).
// Le serveur calcule tout (solde, réservation, numéro) : rien ici ne décide d'un montant versé.

export type WithdrawalStatus = 'requested' | 'processing' | 'unknown' | 'succeeded' | 'failed' | 'cancelled';

export interface DriverWithdrawal {
  id: string;
  amount: number;
  status: WithdrawalStatus;
  phone: string;
  createdAt: string;
  completedAt: string | null;
}

/** Prime donnée par Ezial : déjà comprise dans le solde. */
export interface DriverBonus { id: string; amount: number; note: string; at: string }

export interface DriverWallet {
  available: number;
  pendingGains: number;
  reserved: number;
  withdrawn: number;
  week: number;
  year: number;
  autoEnabled: boolean;
  min: number | null;
  max: number | null;
  phone: string | null;
  /** Moyen du numéro de réception validé : Wave ou Orange Money. */
  provider: 'wave' | 'orange_money';
  pendingPhone: string | null;
  bonuses: DriverBonus[];
  history: DriverWithdrawal[];
}

const STATUSES: WithdrawalStatus[] = ['requested', 'processing', 'unknown', 'succeeded', 'failed', 'cancelled'];

const int = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
};
const intOrNull = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : int(v));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function parseBonuses(raw: unknown): DriverBonus[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === 'object' && typeof (b as Record<string, unknown>).id === 'string')
    .map((b) => ({ id: b.id as string, amount: int(b.amount), note: strOrNull(b.note) ?? '', at: strOrNull(b.at) ?? '' }));
}

/** Montant saisi pour une prime : null si acceptable, sinon le message (la base revérifie). */
export function bonusInputError(amount: number | null): string | null {
  return amount === null || !Number.isInteger(amount) || amount < 100 || amount > 50_000 ? 'Prime entre 100 et 50 000 FCFA.' : null;
}

export function parseDriverWallet(raw: unknown): DriverWallet {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const method = (r.method && typeof r.method === 'object' ? r.method : null) as Record<string, unknown> | null;
  const pending = (r.pendingMethod && typeof r.pendingMethod === 'object' ? r.pendingMethod : null) as Record<string, unknown> | null;
  const history = Array.isArray(r.history) ? r.history : [];
  return {
    available: int(r.available),
    pendingGains: int(r.pendingGains),
    reserved: int(r.reserved),
    withdrawn: int(r.withdrawn),
    week: int(r.week),
    year: int(r.year),
    autoEnabled: r.enabled === true,
    min: intOrNull(r.min),
    max: intOrNull(r.max),
    phone: method ? strOrNull(method.phone) : null,
    provider: method && method.provider === 'orange_money' ? 'orange_money' : 'wave',
    pendingPhone: pending ? strOrNull(pending.phone) : null,
    bonuses: parseBonuses(r.bonuses),
    history: history
      .map((h) => (h && typeof h === 'object' ? h as Record<string, unknown> : null))
      .filter((h): h is Record<string, unknown> => h !== null && typeof h.id === 'string')
      .map((h) => ({
        id: h.id as string,
        amount: int(h.amount),
        status: (STATUSES.includes(h.status as WithdrawalStatus) ? h.status : 'unknown') as WithdrawalStatus,
        phone: typeof h.phone === 'string' ? h.phone : '',
        createdAt: typeof h.createdAt === 'string' ? h.createdAt : '',
        completedAt: strOrNull(h.completedAt),
      })),
  };
}

/** 9000 → « 9 000 FCFA ». */
export function formatFcfa(n: number): string {
  return `${String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
}

/** Numéro masqué pour l'affichage : +221 77 ••• •• 67. */
export function maskPhone(phone: string | null): string {
  if (!phone) return '';
  const d = phone.replace(/\D/g, '');
  if (d.length < 6) return '•••';
  return `+${d.slice(0, 3)} ${d.slice(3, 5)} ••• •• ${d.slice(-2)}`;
}

export const WITHDRAWAL_LABELS: Record<WithdrawalStatus, string> = {
  requested: 'Demande enregistrée',
  processing: 'En cours',
  unknown: 'En vérification',
  succeeded: 'Effectué',
  failed: 'Échoué, montant disponible',
  cancelled: 'Refusé, montant disponible',
};

/** Un retrait est-il encore en cours (montant réservé) ? */
export function isOpenWithdrawal(s: WithdrawalStatus): boolean {
  return s === 'requested' || s === 'processing' || s === 'unknown';
}

/**
 * Contrôle d'affichage avant envoi (le serveur revérifie tout) : null si la saisie est acceptable, sinon le message.
 */
export function withdrawalInputError(w: DriverWallet, amount: number | null, all: boolean): string | null {
  if (!w.phone) return 'Ajoutez d’abord votre numéro Wave.';
  if (w.pendingPhone) return 'Votre nouveau numéro est en cours de vérification par Ezial.';
  if (w.history.some((h) => isOpenWithdrawal(h.status))) return 'Un retrait est déjà en cours. Attendez son résultat.';
  const value = all ? w.available : amount;
  if (value === null || !Number.isInteger(value) || value <= 0) return 'Indiquez un montant.';
  if (value > w.available) return `Montant supérieur à votre solde disponible (${formatFcfa(w.available)}).`;
  if (w.min !== null && value < w.min) return `Montant minimum : ${formatFcfa(w.min)}.`;
  if (w.max !== null && value > w.max) return `Montant maximum : ${formatFcfa(w.max)}.`;
  return null;
}

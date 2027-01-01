// « Mon solde » (administration) : réponse de admin_owner_wallet (docs/sql/mon-solde.sql). Pur, testé. Le serveur revérifie tout.
export type OwnerProvider = 'wave' | 'orange_money';
export type OwnerTransferStatus = 'requested' | 'processing' | 'unknown' | 'succeeded' | 'failed';
export interface OwnerAccount { provider: OwnerProvider; phone: string; balance: number; available: number; due: { label: string; amount: number }[]; checkedAt: string | null }
export interface OwnerTransfer { id: string; provider: OwnerProvider; amount: number; status: OwnerTransferStatus; at: string; canResolve: boolean }
export interface OwnerWallet { enabled: boolean; dailyMax: number; leftToday: number; sales: number; orders: number; accounts: OwnerAccount[]; history: OwnerTransfer[] }

export const OWNER_PROVIDER_LABEL: Record<OwnerProvider, string> = { wave: 'Wave', orange_money: 'Orange Money' };
export const OWNER_STATUS_LABEL: Record<OwnerTransferStatus, string> = {
  requested: 'En cours', processing: 'En cours', unknown: 'À vérifier', succeeded: 'Envoyé', failed: 'Non envoyé',
};

type Row = Record<string, unknown>;
const int = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {});
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.map(obj) : []);
const isProvider = (v: unknown): v is OwnerProvider => v === 'wave' || v === 'orange_money';

export function parseOwnerWallet(raw: unknown): OwnerWallet | null {
  const r = obj(raw);
  const accounts = rows(r.accounts).filter((a) => isProvider(a.provider));
  if (accounts.length === 0) return null;
  return {
    enabled: r.enabled === true, dailyMax: int(r.dailyMax), leftToday: int(r.leftToday), sales: int(obj(r.sales).amount), orders: int(obj(r.sales).orders),
    accounts: accounts.map((a) => ({
      provider: a.provider as OwnerProvider, phone: text(a.phone), balance: int(a.balance), available: Math.max(0, int(a.available)), checkedAt: text(a.checkedAt) || null,
      due: [
        { label: 'Fournisseurs à payer', amount: int(a.dueSuppliers) }, { label: 'Boutiques à payer', amount: int(a.dueShops) },
        { label: 'Livreurs à payer', amount: int(a.dueDrivers) }, { label: 'Livraisons à venir', amount: int(a.dueDeliveries) },
        { label: 'Clientes à rembourser', amount: int(a.dueRefunds) },
      ].filter((d) => d.amount > 0),
    })),
    history: rows(r.history).filter((t) => isProvider(t.provider) && text(t.id)).map((t) => ({
      id: text(t.id), provider: t.provider as OwnerProvider, amount: int(t.amount), at: text(t.at), canResolve: t.canResolve === true,
      // Statut inconnu : jamais présenté comme réussi.
      status: (text(t.status) in OWNER_STATUS_LABEL ? text(t.status) : 'unknown') as OwnerTransferStatus,
    })),
  };
}

/** Montant tapé (« 15 000 ») → entier, sinon null. */
export function parseAmountInput(value: string): number | null {
  const d = value.replace(/[\s\u202f\u00a0.]/g, '').replace(/(fcfa|f)$/i, '');
  return /^\d{1,9}$/.test(d) ? Number(d) : null;
}

export const hasOpenTransfer = (w: OwnerWallet): boolean => w.history.some((t) => t.status === 'requested' || t.status === 'processing' || t.status === 'unknown');
/** Le plus grand montant transférable maintenant : disponible du compte et reste du jour. */
export const maxTransfer = (w: OwnerWallet, a: OwnerAccount): number => Math.max(0, Math.min(a.available, w.leftToday));

export function transferError(w: OwnerWallet, a: OwnerAccount, amount: number | null, fcfa: (n: number) => string): string | null {
  if (!w.enabled) return 'Les transferts ne sont pas encore allumés.';
  if (hasOpenTransfer(w)) return 'Un transfert est déjà en cours.';
  if (!amount || amount <= 0) return 'Indiquez un montant.';
  if (amount > a.available) return `Vous pouvez retirer ${fcfa(a.available)} au maximum sur ce compte.`;
  if (amount > w.leftToday) return `Limite du jour : il reste ${fcfa(w.leftToday)}.`;
  return null;
}

// Admin > Livreurs : solde, payé et reste à payer (réponse de admin_driver_wallets, docs/sql/admin-solde-livreurs.sql). Pur, testé.
import { parseBonuses, WITHDRAWAL_LABELS, type DriverBonus, type WithdrawalStatus } from './driverWalletCore.ts';

export interface AdminDriverPayment { id: string; amount: number; status: WithdrawalStatus; label: string; at: string }
export interface AdminDriverDelivery { orderId: string; orderNumber: string; neighborhood: string; gain: number; deliveredAt: string | null }
export interface AdminDriverWallet {
  driverId: string;
  /** Gagné, pas encore payé ni demandé. */ due: number;
  /** Retrait demandé, en route. */ inProgress: number;
  paid: number;
  /** Livraisons en cours. */ upcoming: number;
  earned: number;
  payments: AdminDriverPayment[];
  bonuses: DriverBonus[];
  deliveries: AdminDriverDelivery[];
}

type Row = Record<string, unknown>;
const int = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v.filter((r): r is Row => Boolean(r) && typeof r === 'object') : []);

export function parseAdminDriverWallets(raw: unknown): AdminDriverWallet[] {
  return rows(raw).filter((r) => text(r.driverId)).map((r) => ({
    driverId: text(r.driverId), due: int(r.due), inProgress: int(r.inProgress), paid: int(r.paid), upcoming: int(r.upcoming), earned: int(r.earned),
    payments: rows(r.payments).map((p) => {
      const status = (text(p.status) in WITHDRAWAL_LABELS ? text(p.status) : 'unknown') as WithdrawalStatus;
      const how = p.manual === true ? 'À la main' : p.provider === 'orange_money' ? 'Orange Money' : 'Wave';
      return { id: text(p.id), amount: int(p.amount), status, label: `${how} · ${WITHDRAWAL_LABELS[status]}`, at: text(p.at) };
    }),
    bonuses: parseBonuses(r.bonuses),
    deliveries: rows(r.deliveries).map((d) => ({ orderId: text(d.orderId), orderNumber: text(d.orderNumber), neighborhood: text(d.neighborhood), gain: int(d.gain), deliveredAt: text(d.deliveredAt) || null })),
  }));
}

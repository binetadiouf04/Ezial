// « Commande retournée » et message WhatsApp à la cliente depuis l'admin (docs/sql/commande-retournee.sql). Code pur, testé ; la base revérifie tout.
export interface OrderReturnInfo {
  eligible: boolean;
  delivered: boolean;
  /** Encore remboursable, livraison comprise. */ left: number;
  /** Articles seuls. */ itemsAmount: number;
  driverGain: number;
  driverName: string;
  incident: { reason: string; comment: string; at: string } | null;
  paidOut: { name: string; amount: number }[];
  returned: { at: string; refund: number; refundStatus: string; restocked: boolean; driverPaid: number; note: string } | null;
}

type Row = Record<string, unknown>;
const row = (v: unknown): Row | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null);
const int = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.max(0, Math.trunc(Number(v))) : 0);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

export function parseOrderReturnInfo(raw: unknown): OrderReturnInfo | null {
  const r = row(raw);
  if (!r) return null;
  const i = row(r.incident), b = row(r.returned);
  return {
    eligible: r.eligible === true, delivered: r.delivered === true, left: int(r.left), itemsAmount: int(r.itemsAmount),
    driverGain: int(r.driverGain), driverName: text(r.driverName),
    incident: i && text(i.reason) ? { reason: text(i.reason), comment: text(i.comment), at: text(i.reportedAt) } : null,
    paidOut: (Array.isArray(r.paidOut) ? r.paidOut : []).map(row).filter((p): p is Row => p !== null).map((p) => ({ name: text(p.name), amount: int(p.amount) })),
    returned: b ? { at: text(b.at), refund: int(b.refund), refundStatus: text(b.refundStatus), restocked: b.restocked === true, driverPaid: int(b.driverPaid), note: text(b.note) } : null,
  };
}

/** Montant du remboursement choisi ; null si la saisie n'est pas acceptable. Rien n'est choisi d'avance : c'est elle qui décide. */
export function returnRefund(choice: 'all' | 'items' | 'none' | 'other' | null, other: string, info: OrderReturnInfo): number | null {
  if (choice === 'all') return info.left;
  if (choice === 'items') return info.itemsAmount;
  if (choice === 'none') return 0;
  if (choice !== 'other' || !/\d/.test(other)) return null;
  const n = Number(other.replace(/\s/g, ''));
  return Number.isInteger(n) && n > 0 && n <= info.left ? n : null;
}

/** « EZI-261230-000128 » → « 128 ». */
export const shortOrderNumber = (n: string): string => String(Number(n.split('-').pop()) || n);

export function customerContactMessage(firstName: string, orderNumber: string): string {
  const name = firstName.trim();
  return `Bonjour${name && name !== 'Client' ? ` ${name}` : ''}, c’est Ezial, au sujet de votre commande n° ${shortOrderNumber(orderNumber)}.`;
}

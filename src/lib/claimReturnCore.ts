// « Accepter le retour » (docs/sql/retour-livreur.sql) : lecture et message proposé. Code pur, testé ; la base revérifie tout.
export interface ReturnItem { id: string; name: string; options: string; amount: number }
export interface ClaimReturnInfo {
  eligible: boolean; firstName: string; phone: string; provider: 'wave' | 'orange_money'; hasEmail: boolean;
  /** Encore remboursable. */ left: number;
  /** Au-dessus, l'envoi demande un clic de l'admin. */ maxAuto: number;
  /** Livreur qui avait livré la commande. */ driverId: string;
  itemId: string; items: ReturnItem[];
  pickup: { status: 'available' | 'accepted' | 'deposited' | 'cancelled'; driverName: string; collected: boolean; amount: number; refundStatus: string } | null;
}

type Row = Record<string, unknown>;
const row = (v: unknown): Row | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : null);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const int = (v: unknown): number => (Number.isFinite(Number(v)) ? Math.max(0, Math.trunc(Number(v))) : 0);

export function parseClaimReturnInfo(raw: unknown): ClaimReturnInfo | null {
  const r = row(raw);
  if (!r) return null;
  const p = row(r.pickup);
  return {
    eligible: r.eligible === true, firstName: text(r.firstName), phone: text(r.phone), provider: r.provider === 'orange_money' ? 'orange_money' : 'wave', hasEmail: r.hasEmail === true,
    left: int(r.left), maxAuto: int(r.maxAuto), driverId: text(r.driverId), itemId: text(r.itemId),
    items: (Array.isArray(r.items) ? r.items : []).map(row).filter((i): i is Row => i !== null && text(i.id) !== '').map((i) => ({ id: text(i.id), name: text(i.name), options: text(i.options), amount: int(i.amount) })),
    pickup: p ? { status: text(p.status) as 'available', driverName: text(p.driverName), collected: p.collected === true, amount: int(p.amount), refundStatus: text(p.refundStatus) } : null,
  };
}

/** Somme saisie ; null si elle n'est pas acceptable. */
export function returnAmount(value: string, left: number): number | null {
  const n = /^\d[\d\s]*$/.test(value.trim()) ? Number(value.replace(/\s/g, '')) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= left ? n : null;
}

const fcfa = (n: number): string => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;

/** Message proposé à la cliente : l'admin peut tout réécrire. `fee` : frais de retour déjà retirés de la somme. */
export function returnMessage(firstName: string, itemName: string, amount: number, fee = 0): string {
  const dress = /^robe\b/i.test(itemName);
  return `Bonjour${firstName ? ` ${firstName}` : ''}, merci pour votre message. Je suis désolée pour ${dress ? 'la robe' : 'votre article'}. Votre retour est accepté : vous serez remboursée de ${fcfa(amount)} dès qu’on l’aura ${dress ? 'récupérée' : 'récupéré'}${fee > 0 ? ` (les ${fcfa(fee)} de frais de retour sont déjà retirés)` : ''}. Le livreur vous contactera pour programmer le retour.`;
}

/** Où en est le retour, en une phrase. */
export function returnProgress(p: NonNullable<ClaimReturnInfo['pickup']>): string {
  const who = p.driverName || 'Un livreur';
  if (p.refundStatus === 'paid') return `Remboursement de ${fcfa(p.amount)} envoyé.`;
  if (p.refundStatus === 'authorized' || p.refundStatus === 'processing') return `Article récupéré. Remboursement de ${fcfa(p.amount)} en cours d’envoi.`;
  if (p.refundStatus === 'uncertain' || p.refundStatus === 'failed') return `Remboursement de ${fcfa(p.amount)} à vérifier dans Remboursements.`;
  if (p.refundStatus === 'cancelled') return 'Remboursement annulé.';
  if (p.status === 'cancelled') return `Retour annulé. Les ${fcfa(p.amount)} attendent votre décision dans Remboursements.`;
  if (p.collected) return `Article récupéré. Envoyez les ${fcfa(p.amount)} dans Remboursements.`;
  return p.status === 'accepted' ? `${who} a accepté et va récupérer l’article.` : `En attente : ${p.driverName ? `${who} n’a pas encore accepté` : 'aucun livreur n’a encore accepté'}.`;
}

// Totaux de l'écran Admin › Finances. Source unique : le registre des ventes (seller_transactions, type « sale »), où une vente
// n'est écrite qu'une fois la commande PAYÉE et passe à « cancelled » quand elle est annulée. Jamais order_shops, qui contient
// aussi les commandes dont le paiement n'a pas abouti (69 700 FCFA affichés au lieu de 13 900 le 25 déc. 2026).
export interface SaleLedgerRow { shop_id: string; order_id?: string | null; gross_amount: number | null; commission_amount: number | null; net_amount: number | null; status: string | null }

export interface ShopSalesTotals { sales: number; commission: number; net: number }

/** Une vente annulée (remboursée au client) ne compte ni dans les ventes ni dans ce qui est dû. */
export function countsAsSale(row: { status: string | null }): boolean {
  return row.status !== 'cancelled';
}

export function salesByShop(rows: SaleLedgerRow[]): Map<string, ShopSalesTotals> {
  const out = new Map<string, ShopSalesTotals>();
  for (const r of rows) {
    if (!countsAsSale(r)) continue;
    const t = out.get(r.shop_id) ?? { sales: 0, commission: 0, net: 0 };
    t.sales += Number(r.gross_amount) || 0;
    t.commission += Number(r.commission_amount) || 0;
    t.net += Number(r.net_amount) || 0;
    out.set(r.shop_id, t);
  }
  return out;
}

/** Ezial Boutique : une commande retournée ne compte plus. Autre boutique : la ligne reste, l'argent lui est encore dû
 *  (un retour réclamé à la boutique passe déjà en « cancelled » ou « à récupérer »). */
export function ledgerWithoutReturns<T extends { order_id?: string | null }>(rows: T[], returned: ReadonlySet<string>, isOfficial: boolean): T[] {
  return isOfficial ? rows.filter((r) => !r.order_id || !returned.has(r.order_id)) : rows;
}

/** « Ventes réelles », toutes boutiques : jamais les commandes retournées. */
export function realSalesTotal(rows: SaleLedgerRow[], returned: ReadonlySet<string>): number {
  let total = 0;
  for (const t of salesByShop(ledgerWithoutReturns(rows, returned, true)).values()) total += t.sales;
  return total;
}

export type ShopFinanceStatus = 'no_sales' | 'settled' | 'owing' | 'own';

/** Ezial Boutique est la vôtre : rien ne lui est « à verser » (ses fournisseurs sont payés à part). */
export function remainingDue(net: number, alreadyPaid: number, isOfficial: boolean): number {
  return isOfficial ? 0 : net - alreadyPaid;
}

export function financeStatus(net: number, remaining: number, isOfficial: boolean): ShopFinanceStatus {
  if (net <= 0) return 'no_sales';
  if (isOfficial) return 'own';
  return remaining <= 0 ? 'settled' : 'owing';
}

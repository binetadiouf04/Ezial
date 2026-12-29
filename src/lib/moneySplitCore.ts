// Séparer l'argent de chacun (demande de la personne, 29 déc. 2026) : Ezial Boutique revend des articles de fournisseurs, qui sont
// d'autres boutiques. Une commande Ezial + fournisseur est donc une commande multiboutique : chacun son montant. Code pur, testé.

export interface SupplierShare { orderId: string; supplierName: string; amount: number; paid: boolean; costMissing: boolean }
export interface SupplierTotal { name: string; amount: number; unpaid: number; costMissing: boolean }

/** Parts des fournisseurs regroupées par fournisseur, la plus grosse d'abord. */
export function supplierTotals(shares: readonly SupplierShare[]): SupplierTotal[] {
  const byName = new Map<string, SupplierTotal>();
  for (const s of shares) {
    const t = byName.get(s.supplierName) ?? { name: s.supplierName, amount: 0, unpaid: 0, costMissing: false };
    t.amount += s.amount;
    if (!s.paid) t.unpaid += s.amount;
    t.costMissing = t.costMissing || s.costMissing;
    byName.set(s.supplierName, t);
  }
  return [...byName.values()].sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'fr'));
}

export interface OrderShopMoney { shopName: string; official: boolean; subtotal: number; commission: number }
export interface MoneyRow { key: string; name: string; kind: 'ezial' | 'supplier' | 'shop'; amount: number; note: string }

/**
 * « Qui reçoit quoi » d'une commande : chaque fournisseur, chaque boutique partenaire (commission déduite), et ce qui reste à Ezial.
 * Toujours en net : `subtotal` est au prix promo, et `promoCost` (code ou offre payé par Ezial) est retiré de la part d'Ezial.
 */
export function splitOrderMoney(shops: readonly OrderShopMoney[], suppliers: readonly SupplierShare[], promoCost = 0): MoneyRow[] {
  const totals = supplierTotals(suppliers);
  const rows: MoneyRow[] = totals.map((t) => ({
    key: `f-${t.name}`, name: t.name, kind: 'supplier', amount: t.amount,
    note: t.costMissing ? 'Fournisseur, prix d’achat manquant' : t.unpaid > 0 ? 'Fournisseur, à payer' : 'Fournisseur, payé',
  }));
  for (const [i, s] of shops.entries()) {
    if (!s.official) rows.push({ key: `b-${i}`, name: s.shopName, kind: 'shop', amount: s.subtotal - s.commission, note: 'Boutique partenaire, commission déduite' });
  }
  const official = shops.filter((s) => s.official).reduce((sum, s) => sum + s.subtotal, 0);
  const commissions = shops.filter((s) => !s.official).reduce((sum, s) => sum + s.commission, 0);
  const own = official - totals.reduce((sum, t) => sum + t.amount, 0);
  if (own !== 0 || official > 0) rows.push({ key: 'ezial', name: 'Ezial Boutique', kind: 'ezial', amount: own, note: totals.length > 0 ? 'Reste après les fournisseurs' : 'Ses articles' });
  if (promoCost > 0) rows.push({ key: 'promo', name: 'Code ou offre', kind: 'ezial', amount: -promoCost, note: 'Réduction payée par Ezial' });
  if (commissions > 0) rows.push({ key: 'commission', name: 'Ezial', kind: 'ezial', amount: commissions, note: 'Commissions' });
  return rows;
}

/** « Total produits » d'une commande en net : prix promo des articles, jamais le prix de base (demande du 29 déc. 2026). */
export function netProductsTotal(productsSubtotal: number, discountAmount: number, promoDiscount: number): number {
  return Math.max(0, productsSubtotal - Math.max(0, discountAmount - promoDiscount));
}

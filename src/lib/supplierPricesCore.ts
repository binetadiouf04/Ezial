// Prix fournisseur affichés sur les commandes (demande de la personne, 29 déc. 2026). Code pur, testé.
export interface SupplierPrice { supplierName: string; unitCost: number | null; lineCost: number | null; paid: boolean }
export interface SupplierPrices {
  /** Par article de commande. */
  byItem: Map<string, SupplierPrice>;
  /** Par commande, et par part de boutique : une ligne par fournisseur. */
  byOrder: Map<string, SupplierPrice[]>;
}
export const NO_SUPPLIER_PRICES: SupplierPrices = { byItem: new Map(), byOrder: new Map() };

export function groupSupplierPrices(rows: readonly Record<string, unknown>[]): SupplierPrices {
  const byItem = new Map<string, SupplierPrice>();
  const byOrder = new Map<string, SupplierPrice[]>();
  const cost = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  for (const r of rows) {
    const p: SupplierPrice = { supplierName: String(r.supplier_name ?? 'Fournisseur'), unitCost: cost(r.unit_cost), lineCost: cost(r.line_cost), paid: r.paid === true };
    byItem.set(String(r.order_item_id), p);
    for (const id of [r.order_id, r.order_shop_id]) {
      if (typeof id !== 'string') continue;
      const list = byOrder.get(id) ?? [];
      const same = list.find((x) => x.supplierName === p.supplierName);
      if (same) { same.lineCost = same.lineCost === null || p.lineCost === null ? null : same.lineCost + p.lineCost; same.unitCost = null; }
      else list.push({ ...p });
      byOrder.set(id, list);
    }
  }
  return { byItem, byOrder };
}

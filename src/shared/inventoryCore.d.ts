export interface InventoryRow {
  id: string; reference: string | null; name: string; category: string; status: string;
  basePrice: number; promoPrice: number | null; promoState: 'none' | 'active' | 'scheduled' | 'ended';
  promoStart: string | null; promoEnd: string | null; supplier: string | null; supplierCost: number | null; ownCost: number | null;
  stock: number; sold: number;
}
export interface InventoryLine extends InventoryRow {
  categoryLabel: string; promoText: string; salePrice: number; purchaseCost: number | null; costSource: 'supplier' | 'own' | null;
  costEditable: boolean; unitProfit: number | null; margin: number | null; realizedProfit: number | null;
}
export const CATEGORY_LABELS: Record<string, string>;
export function categoryLabel(c: string): string;
export function promoLabel(row: Pick<InventoryRow, 'promoState' | 'promoStart' | 'promoEnd'>): string;
export function inventoryLine(row: InventoryRow): InventoryLine;
export function inventorySummary(lines: InventoryLine[]): { count: number; missingCost: number; unitsSold: number; realizedProfit: number; lowMargin: number };
export function parseCostInput(text: string): { ok: true; value: number | null } | { ok: false };
export function inventoryCsv(lines: InventoryLine[]): string;

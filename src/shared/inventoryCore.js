// Inventaire Ezial Boutique — calculs purs (Ezial Admin › Inventaire), testés par inventoryCore.test.mjs.
// Mêmes informations que le tableau « Inventaire Ezial Boutique » : prix de vente actuel, prix d'achat,
// bénéfice net par unité (prix de vente − prix d'achat ; Ezial Boutique ne paie pas de commission),
// marge, bénéfice réalisé (bénéfice × ventes). Hors livraison, frais de paiement et emballage.

export const CATEGORY_LABELS = { beaute: 'Beauté', bijoux: 'Bijoux et montres', parfums: 'Parfums', vetements: 'Vêtements' };

const DATE_FR = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', day: '2-digit', month: '2-digit', year: 'numeric' });

export function categoryLabel(c) {
  return CATEGORY_LABELS[c] ?? (c ? c.charAt(0).toUpperCase() + c.slice(1) : '');
}

/** Libellé de la promotion, comme dans le tableau. */
export function promoLabel(row) {
  const d = (iso) => (iso ? DATE_FR.format(new Date(iso)) : '');
  switch (row.promoState) {
    case 'active': return row.promoEnd ? `Active jusqu’au ${d(row.promoEnd)}` : 'Active';
    case 'scheduled': return `Prévue à partir du ${d(row.promoStart)}`;
    case 'ended': return row.promoEnd ? `Terminée le ${d(row.promoEnd)}` : 'Terminée';
    default: return 'Aucune';
  }
}

/** Une ligne d'inventaire complétée par les calculs. */
export function inventoryLine(row) {
  const salePrice = row.promoState === 'active' && typeof row.promoPrice === 'number' ? row.promoPrice : row.basePrice;
  const purchaseCost = typeof row.supplierCost === 'number' ? row.supplierCost : typeof row.ownCost === 'number' ? row.ownCost : null;
  const unitProfit = purchaseCost === null ? null : salePrice - purchaseCost;
  const margin = unitProfit === null || !salePrice ? null : unitProfit / salePrice;
  const sold = Number(row.sold) || 0;
  return {
    ...row,
    categoryLabel: categoryLabel(row.category),
    promoText: promoLabel(row),
    salePrice,
    purchaseCost,
    costSource: typeof row.supplierCost === 'number' ? 'supplier' : typeof row.ownCost === 'number' ? 'own' : null,
    costEditable: !row.supplier,
    unitProfit,
    margin,
    sold,
    realizedProfit: unitProfit === null ? null : unitProfit * sold,
  };
}

export function inventorySummary(lines) {
  const withCost = lines.filter((l) => l.purchaseCost !== null);
  return {
    count: lines.length,
    missingCost: lines.length - withCost.length,
    unitsSold: lines.reduce((s, l) => s + l.sold, 0),
    realizedProfit: withCost.reduce((s, l) => s + (l.realizedProfit ?? 0), 0),
    lowMargin: withCost.filter((l) => l.margin !== null && l.margin < 0.15).length,
  };
}

/** Saisie d'un prix d'achat : « 8 000 », « 8000 F », vide = effacer. */
export function parseCostInput(text) {
  const t = String(text ?? '').replace(/[\s  ]/g, '').replace(/fcfa|f$/i, '');
  if (t === '') return { ok: true, value: null };
  if (!/^\d+$/.test(t)) return { ok: false };
  const n = Number(t);
  return n > 0 && n <= 100000000 ? { ok: true, value: n } : { ok: false };
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
  // Jamais de formule exécutée à l'ouverture dans Excel.
  const safe = /^[=+\-@]/.test(s) && typeof v !== 'number' ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Export CSV pour Excel en français (séparateur « ; », BOM UTF-8). */
export function inventoryCsv(lines) {
  const head = ['Référence', 'Produit', 'Catégorie', 'Prix de base (FCFA)', 'Prix promo (FCFA)', 'Promotion', 'Prix de vente actuel (FCFA)',
    'Fournisseur', "Prix d'achat (FCFA)", 'Bénéfice net / unité (FCFA)', 'Marge (%)', 'Stock', 'Ventes (unités)', 'Bénéfice réalisé (FCFA)'];
  const rows = lines.map((l) => [l.reference, l.name, l.categoryLabel, l.basePrice, l.promoPrice ?? null, l.promoText, l.salePrice,
    l.supplier ?? '', l.purchaseCost, l.unitProfit, l.margin === null ? null : Math.round(l.margin * 1000) / 10, Number(l.stock) || 0, l.sold, l.realizedProfit]);
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
}

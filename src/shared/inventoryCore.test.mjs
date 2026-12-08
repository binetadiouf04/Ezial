import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inventoryLine, inventorySummary, parseCostInput, inventoryCsv, promoLabel } from './inventoryCore.js';

const base = { id: '1', reference: 'EZ-EZI-0070', name: 'Montre Casio', category: 'bijoux', status: 'active', basePrice: 15000, promoPrice: 12000,
  promoState: 'active', promoStart: null, promoEnd: null, supplier: 'Diwaanu Wakana', supplierCost: 8000, ownCost: null, stock: 30, sold: 3 };

test('promotion active : prix de vente = prix promo, bénéfice et marge', () => {
  const l = inventoryLine(base);
  assert.equal(l.salePrice, 12000); assert.equal(l.unitProfit, 4000); assert.equal(Math.round(l.margin * 100), 33);
  assert.equal(l.realizedProfit, 12000); assert.equal(l.costEditable, false); assert.equal(l.categoryLabel, 'Bijoux et montres');
});
test('promotion terminée : prix de base, comme le site', () => {
  const l = inventoryLine({ ...base, promoState: 'ended', promoEnd: '2026-11-18T00:00:00Z' });
  assert.equal(l.salePrice, 15000); assert.equal(l.unitProfit, 7000);
  assert.equal(promoLabel({ promoState: 'ended', promoEnd: '2026-11-18T00:00:00Z', promoStart: null }), 'Terminée le 18/11/2026');
});
test('sans fournisseur : prix d’achat saisi, sinon vide (aucun calcul inventé)', () => {
  const own = inventoryLine({ ...base, supplier: null, supplierCost: null, ownCost: 10000, promoState: 'none', promoPrice: null });
  assert.equal(own.purchaseCost, 10000); assert.equal(own.unitProfit, 5000); assert.equal(own.costEditable, true);
  const none = inventoryLine({ ...base, supplier: null, supplierCost: null, ownCost: null });
  assert.equal(none.unitProfit, null); assert.equal(none.margin, null); assert.equal(none.realizedProfit, null);
});
test('résumé : prix manquants, ventes, bénéfice réalisé, marges faibles', () => {
  const s = inventorySummary([inventoryLine(base), inventoryLine({ ...base, id: '2', supplier: null, supplierCost: null, ownCost: null }),
    inventoryLine({ ...base, id: '3', supplierCost: 11000, sold: 1 })]);
  assert.deepEqual(s, { count: 3, missingCost: 1, unitsSold: 7, realizedProfit: 12000 + 1000, lowMargin: 1 });
});
test('saisie du prix d’achat', () => {
  assert.deepEqual(parseCostInput('8 000'), { ok: true, value: 8000 });
  assert.deepEqual(parseCostInput('8000 FCFA'), { ok: true, value: 8000 });
  assert.deepEqual(parseCostInput(''), { ok: true, value: null });
  assert.deepEqual(parseCostInput('-5'), { ok: false });
  assert.deepEqual(parseCostInput('0'), { ok: false });
  assert.deepEqual(parseCostInput('12,5'), { ok: false });
});
test('export CSV : séparateur « ; », BOM, pas de formule exécutable', () => {
  const csv = inventoryCsv([inventoryLine({ ...base, name: '=HYPERLINK("x")' })]);
  assert.ok(csv.startsWith('﻿Référence;Produit;'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.includes(';33,3;'));
});

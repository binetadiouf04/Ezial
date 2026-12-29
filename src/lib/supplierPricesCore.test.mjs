import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupSupplierPrices } from './supplierPricesCore.ts';

const row = (item, supplier_name, line_cost, extra = {}) => ({ order_item_id: item, order_id: 'o1', order_shop_id: 's1', supplier_name, unit_cost: line_cost, line_cost, paid: false, ...extra });

test('prix fournisseur : par article, et total par fournisseur sur la commande', () => {
  const p = groupSupplierPrices([row('i1', 'Momo', 2500), row('i2', 'Momo', 2500), row('i3', 'El Capo', 15000, { paid: true })]);
  assert.equal(p.byItem.get('i1').lineCost, 2500);
  assert.deepEqual(p.byOrder.get('o1').map((x) => [x.supplierName, x.lineCost, x.paid]), [['Momo', 5000, false], ['El Capo', 15000, true]]);
  assert.deepEqual(p.byOrder.get('s1'), p.byOrder.get('o1')); // Ezial Pro lit la même commande par sa part de boutique
  assert.equal(p.byItem.get('i1').lineCost, 2500); // l'addition ne change pas la ligne d'origine
});

test('prix d’achat manquant : jamais compté comme zéro', () => {
  const p = groupSupplierPrices([row('i1', 'Momo', 2500), row('i2', 'Momo', null)]);
  assert.equal(p.byItem.get('i2').lineCost, null);
  assert.equal(p.byOrder.get('o1')[0].lineCost, null);
});

test('le livreur et l’équipe ne voient jamais ce prix', () => {
  for (const f of ['../pro/pages/seller/TeamOrders.tsx', '../pro/pages/driver/DriverMissionDetail.tsx', '../pro/pages/driver/DriverItemList.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /useSupplierPrices|order_supplier_prices/);
  }
});

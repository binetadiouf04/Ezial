import test from 'node:test';
import assert from 'node:assert/strict';
import { netProductsTotal, splitOrderMoney, supplierTotals } from './moneySplitCore.ts';

const share = (supplierName, amount, paid = false, costMissing = false) => ({ orderId: 'o', supplierName, amount, paid, costMissing });

test('commande 89 : boucles d’oreilles d’Ezial + débardeurs de Momo', () => {
  const rows = splitOrderMoney([{ shopName: 'Ezial Boutique', official: true, subtotal: 7500, commission: 0 }], [share('Momo', 2500, true), share('Momo', 2500, true)]);
  assert.deepEqual(rows.map((r) => [r.name, r.amount]), [['Momo', 5000], ['Ezial Boutique', 2500]]);
  assert.equal(rows[0].note, 'Fournisseur, payé');
});

test('quatre endroits : chacun son argent, et le total retombe sur le prix des articles', () => {
  const shops = [{ shopName: 'Djeloclothing', official: false, subtotal: 15000, commission: 1500 }, { shopName: 'Ezial Boutique', official: true, subtotal: 20500, commission: 0 }];
  const rows = splitOrderMoney(shops, [share('El Capo', 10000), share('Momo', 6000)]);
  assert.deepEqual(rows.map((r) => [r.name, r.amount]), [['El Capo', 10000], ['Momo', 6000], ['Djeloclothing', 13500], ['Ezial Boutique', 4500], ['Ezial', 1500]]);
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), 35500);
});

test('sans fournisseur, prix d’achat manquant et reste à payer', () => {
  assert.deepEqual(splitOrderMoney([{ shopName: 'Ezial Boutique', official: true, subtotal: 3000, commission: 0 }], []).map((r) => [r.amount, r.note]), [[3000, 'Ses articles']]);
  assert.equal(splitOrderMoney([], [share('X', 0, false, true)])[0].note, 'Fournisseur, prix d’achat manquant');
  assert.deepEqual(supplierTotals([share('A', 1000, true), share('A', 500)]), [{ name: 'A', amount: 1500, unpaid: 500, costMissing: false }]);
});

test('net : prix promo et non prix de base, offres retirées de la part d’Ezial', () => {
  assert.equal(netProductsTotal(15000, 4100, 0), 10900); // commande 80 : article en promo
  assert.equal(netProductsTotal(7000, 2700, 2700), 7000); // commande 87 : offre, affichée sur sa propre ligne
  assert.equal(netProductsTotal(8000, 0, 0), 8000);
  const rows = splitOrderMoney([{ shopName: 'Ezial Boutique', official: true, subtotal: 7000, commission: 0 }], [share('Momo', 6000, true)], 2700);
  assert.deepEqual(rows.map((r) => r.amount), [6000, 1000, -2700]);
  assert.equal(rows.reduce((s, r) => s + r.amount, 0), 4300); // ce que la cliente a payé pour l'article
});

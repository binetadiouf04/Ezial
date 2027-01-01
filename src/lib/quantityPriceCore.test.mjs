import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bestTotal, parseQuantityPrices, quantityDiscounts, tierDraftError, tiersFor, tiersFromDrafts, tiersText } from './quantityPriceCore.ts';

const huiles = [{ option: 'Volume', value: '3 ml', qty: 3, price: 2500 }, { option: 'Volume', value: '3 ml', qty: 12, price: 9500 }];
const ligne = (senteur, quantity, volume = '3 ml', unitPrice = 1000) => ({ productId: 'h', variants: { Volume: volume, Senteur: senteur }, unitPrice, quantity, tiers: huiles });
const somme = (a) => a.reduce((s, n) => s + n, 0);

test('meilleur prix : lots combinés, jamais plus cher qu’à l’unité', () => {
  const t = tiersFor(huiles, { Volume: '3 ml' });
  assert.deepEqual([1, 2, 3, 4, 6, 12, 13, 15, 24].map((n) => bestTotal(n, 1000, t)), [1000, 2000, 2500, 3500, 5000, 9500, 10500, 12000, 19000]);
  assert.equal(bestTotal(3, 1000, [{ qty: 3, price: 9000 }]), 3000);
  assert.equal(bestTotal(3000, 1000, t), 3_000_000);
});

test('senteurs mélangées : elles comptent ensemble, au franc près', () => {
  const lignes = ['Aqua', 'Pink', 'Hawa', 'Oud', 'Rose', 'Vert'].map((s) => ligne(s, 2));
  const r = quantityDiscounts(lignes);
  assert.equal(somme(r), 2500);
  assert.ok(r.every((n) => Number.isInteger(n) && n >= 0));
  assert.equal(somme(quantityDiscounts([ligne('Aqua', 1), ligne('Pink', 1), ligne('Oud', 1)])), 500);
});

test('le 6 ml ne compte pas avec le 3 ml ; un autre article non plus', () => {
  assert.deepEqual(quantityDiscounts([ligne('Aqua', 2), ligne('Aqua', 5, '6 ml', 1500)]), [0, 0]);
  assert.deepEqual(quantityDiscounts([ligne('Aqua', 2), { ...ligne('Aqua', 1), productId: 'x' }]), [0, 0]);
  assert.deepEqual(quantityDiscounts([{ productId: 'a', variants: {}, unitPrice: 500, quantity: 40 }]), [0]);
  assert.deepEqual(quantityDiscounts([{ ...ligne('Aqua', 3.5) }]), [0]);
});

test('lecture : valeurs absurdes ignorées', () => {
  assert.deepEqual(parseQuantityPrices(null), []);
  assert.deepEqual(parseQuantityPrices([{ qty: 1, price: 5 }, { qty: 3, price: 0 }, { qty: 2.5, price: 10 }, 'x', { qty: 3, price: 2500 }]), [{ qty: 3, price: 2500 }]);
  assert.equal(tiersText(tiersFor(huiles, { Volume: '3 ml' }), (n) => `${n} F`), '3 pour 2500 F · 12 pour 9500 F');
});

test('saisie de la vendeuse : erreurs expliquées, lignes inutiles ignorées', () => {
  const d = (qty, price, value = '') => ({ key: 'k', value, qty, price });
  assert.equal(tierDraftError(d('', ''), 1000), null);
  assert.equal(tierDraftError(d('12', '9500'), 1000), null);
  assert.match(tierDraftError(d('1', '900'), 1000), /2 au minimum/);
  assert.match(tierDraftError(d('12', ''), 1000), /Indiquez le prix/);
  assert.match(tierDraftError(d('12', '12000'), 1000), /plus bas/);
  assert.match(tierDraftError(d('12', '800'), 1000), /lot entier/);
  assert.deepEqual(tiersFromDrafts([d('3', '2500', '3 ml'), d('', ''), d('12', '9000', '9 ml'), d('3', '2400', '3 ml')], 'Volume', ['3 ml', '6 ml']),
    [{ option: 'Volume', value: '3 ml', qty: 3, price: 2400 }]);
  assert.deepEqual(tiersFromDrafts([d('6', '5000', '3 ml')], null, []), [{ qty: 6, price: 5000 }]);
});

test('le panier, le paiement et le serveur appliquent la même remise', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../store/AppContext.tsx'), /quantityDiscounts\(/);
  for (const f of ['../pages/CartPage.tsx', '../pages/CheckoutPage.tsx', '../components/CartDrawer.tsx']) assert.match(read(f), /cartLotDiscount/, f);
  const sql = read('../../docs/sql/prix-par-quantite.sql');
  assert.match(sql, /quantity_price_discounts/);
  assert.match(sql, /2000/);
});

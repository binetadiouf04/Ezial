import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { salesByShop, remainingDue, financeStatus } from './adminFinancesCore.ts';

const sale = (shop_id, gross_amount, commission_amount, status) => ({ shop_id, gross_amount, commission_amount, net_amount: gross_amount - commission_amount, status });

test('ventes payées seulement : 3 000 + 10 900 comptent, la vente annulée de 8 000 ne compte pas', () => {
  const t = salesByShop([sale('ezial', 3000, 0, 'available'), sale('ezial', 10900, 0, 'available'), sale('ezial', 8000, 0, 'cancelled')]).get('ezial');
  assert.deepEqual(t, { sales: 13900, commission: 0, net: 13900 });
});

test('une boutique dont la seule commande n’a jamais été payée n’a aucune vente (rien dans le registre)', () => {
  assert.equal(salesByShop([]).get('kimo'), undefined);
  assert.equal(financeStatus(0, 0, false), 'no_sales');
});

test('vendeur : reste dû après commission et versements ; Ezial Boutique : jamais « à verser »', () => {
  const t = salesByShop([sale('v', 10000, 800, 'pending'), sale('v', 5000, 400, 'paid')]).get('v');
  assert.deepEqual(t, { sales: 15000, commission: 1200, net: 13800 });
  assert.equal(remainingDue(t.net, 4600, false), 9200);
  assert.equal(financeStatus(t.net, 9200, false), 'owing');
  assert.equal(financeStatus(t.net, 0, false), 'settled');
  assert.equal(remainingDue(13900, 0, true), 0);
  assert.equal(financeStatus(13900, 0, true), 'own');
});

test('l’écran Finances ne lit plus order_shops (contient les paiements non aboutis)', () => {
  assert.doesNotMatch(readFileSync('src/lib/supabaseAdminFinances.ts', 'utf8'), /from\('order_shops'\)/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Les vendeurs ne doivent jamais recevoir ni afficher le téléphone ou l'e-mail des clients.
const lib = readFileSync(new URL('./supabaseSellerOrders.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('../pro/pages/seller/SellerOrderDetail.tsx', import.meta.url), 'utf8');

test("la lecture des commandes côté vendeur n'utilise jamais select('*') sur orders", () => {
  assert.ok(!/from\('orders'\)\.select\('\*'\)/.test(lib));
});

test('colonnes lues par le vendeur : aucun téléphone ni e-mail', () => {
  const m = lib.match(/SELLER_ORDER_COLUMNS = '([^']+)'/);
  assert.ok(m, 'liste de colonnes explicite attendue');
  const cols = m[1].split(',').map((c) => c.trim());
  for (const forbidden of ['phone', 'email', 'gift_recipient_phone', 'customer_phone']) {
    assert.ok(!cols.includes(forbidden), `colonne interdite : ${forbidden}`);
  }
  for (const needed of ['id', 'order_number', 'first_name', 'neighborhood']) assert.ok(cols.includes(needed));
});

test("la page de commande vendeur n'affiche aucun téléphone", () => {
  assert.ok(!/customerPhone|giftRecipientPhone/.test(lib));
  assert.ok(!/customerPhone|giftRecipientPhone/.test(page));
});

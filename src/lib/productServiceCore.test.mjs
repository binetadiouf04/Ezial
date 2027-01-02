import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cartGifts, giftOf, MAX_READY_DAYS, orderItemName, readyText, slowItems } from './productServiceCore.ts';
import { isNormalDeliveryDay, normalDeliveryDays } from './deliveryDay.ts';

const p = (id, extra = {}) => ({ id, shopId: 's', name: id, stock: 5, ...extra });

test('délai : un seul article lent bloque l’urgence et repousse le premier jour', () => {
  assert.deepEqual(slowItems([p('a'), p('b')]), { names: [], readyDays: 1, text: '' });
  assert.deepEqual(slowItems([p('a'), p('b', { urgentOk: false, readyDays: 3 }), p('c', { urgentOk: false }), undefined]), { names: ['b', 'c'], readyDays: 3, text: 'prêt sous 3 jours' });
  assert.equal(readyText(1), 'prêt sous 1 jour'); assert.equal(readyText(4), 'prêt sous 4 jours'); assert.equal(readyText(null), '');
  const now = Date.parse('2027-01-01T12:00:00Z');
  assert.equal(normalDeliveryDays(now)[0], '2027-01-02'); assert.equal(normalDeliveryDays(now, 30, 3)[0], '2027-01-04');
  assert.equal(isNormalDeliveryDay('2027-01-02', now, 3), false); assert.equal(isNormalDeliveryDay('2027-01-04', now, 3), true);
});

test('délai de préparation : dit à l’étape livraison seulement, jamais sur la fiche produit', () => {
  assert.equal(slowItems([p('a', { urgentOk: false, readyDays: 1 })]).text, 'prêt sous 1 jour');
  assert.equal(slowItems([p('a', { urgentOk: false })]).text, '');
  const read = (f) => readFileSync(new URL(`../pages/${f}`, import.meta.url), 'utf8');
  assert.doesNotMatch(read('ProductPage.tsx'), /readyText|Pas de livraison urgente/);
  assert.match(read('CheckoutPage.tsx'), /Livraison urgente impossible pour cette commande/);
});

test('cadeau : même boutique, en stock, un seul par commande', () => {
  const cat = [p('cils', { giftProductId: 'colle' }), p('cils2', { giftProductId: 'colle' }), p('colle', { stock: 2 }), p('autre', { giftProductId: 'x' }), p('x', { shopId: 't' })];
  assert.equal(giftOf(cat[0], cat)?.id, 'colle');
  assert.equal(giftOf(cat[3], cat), null);
  assert.equal(giftOf(cat[2], cat), null);
  assert.deepEqual(cartGifts([{ productId: 'cils', quantity: 3 }, { productId: 'cils2', quantity: 1 }], cat).map((g) => g.id), ['colle']);
  assert.deepEqual(cartGifts([{ productId: 'cils', quantity: 1 }, { productId: 'colle', quantity: 2 }], cat), []);
  assert.equal(orderItemName('Cadeau offert : Colle', 'Colle'), 'Cadeau offert : Colle'); assert.equal(orderItemName('Ancien', 'Nouveau'), 'Nouveau'); assert.equal(orderItemName('Ancien', undefined), 'Ancien');
});

test('serveur : urgence et jour refusés avant le délai ; cadeau à 0 F, jamais bloquant, jamais un arrêt de plus', () => {
  const sql = readFileSync(new URL('../../docs/sql/cadeau-et-delai.sql', import.meta.url), 'utf8');
  assert.equal(MAX_READY_DAYS, 5); assert.match(sql, /ready_days between 1 and 5\)/);
  assert.match(sql, /Livraison urgente impossible avec/); assert.match(sql, /order_is_collab\(p_order_id\) then return 0/);
  assert.match(sql, /coalesce\(v\.attributes, '\{\}'::jsonb\), 1, 0, 0, 0, 0, 0, 0\)/);
  assert.match(sql, /arrêt supplémentaire/); assert.match(sql, /exception when others then\s+perform ezial_private\.audit/);
});

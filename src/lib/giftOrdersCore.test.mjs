import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { giftCanChange, giftError, giftPayload, giftPhoto, giftPickups, optionsText, parseGiftOrders, parseGiftProducts, suggestedNote } from './giftOrdersCore.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const item = (o) => ({ id: 'i', name: 'Kit cils', quantity: 1, value: 4000, options: {}, place: 'Glossy Girl', ...o });
const order = (o) => ({ id: 'a', number: 'EZI-1', step: 'preparing', firstName: 'Awa', items: [], ...o });

test('À récupérer : mêmes articles réunis, colis partis et articles déjà chez Ezial ignorés', () => {
  const list = parseGiftOrders([order({ items: [item(), item({ id: 'j', place: null, name: 'Brume' })] }), order({ id: 'b', step: 'collecting', items: [item({ quantity: 2 }), item({ id: 'k', name: 'Top', options: { Taille: 'Taille standard', Couleur: 'Rose' }, place: 'Momo' })] }), order({ id: 'c', step: 'delivered', items: [item()] })]);
  assert.deepEqual(giftPickups(list), [{ place: 'Glossy Girl', lines: ['3 × Kit cils'] }, { place: 'Momo', lines: ['1 × Top (Rose)'] }]);
});

test('Lecture sûre : réponse vide ou abîmée, produit sans variante', () => {
  assert.deepEqual(parseGiftOrders(null), []);
  assert.deepEqual(parseGiftOrders([{}, null, 'x']), []);
  assert.deepEqual(parseGiftProducts([{ id: 'p', name: 'X', variants: [] }]), []);
  assert.equal(optionsText({ Taille: 'L', Couleur: 'Rouille' }), 'L, Rouille');
});

test('La photo suit la couleur choisie', () => {
  const [p] = parseGiftProducts([{ id: 'p', name: 'Top', photos: [{ path: 'a.jpg' }, { path: 'b.jpg', color: 'Rose' }], variants: [{ id: 'v', options: { Couleur: 'Rose' }, stock: 1 }, { id: 'w', options: { Couleur: 'Noir' }, stock: 0 }] }]);
  assert.equal(giftPhoto(p, p.variants[0]), 'b.jpg');
  assert.equal(giftPhoto(p, p.variants[1]), 'a.jpg');
});

test('Une seule colle : note proposée pour les lots de 2, pas pour le reste', () => {
  assert.match(suggestedNote('Lot de 2 colle pour faux cils transparente'), /1 SEULE/);
  assert.equal(suggestedNote('Lot de 12 paires de boucles'), '');
});

test('Un prénom et un article suffisent ; l’adresse se complète après', () => {
  const p = { firstName: 'Lili', lastName: '', phone: '', address: '', notes: '' };
  const d = { key: '1', variantId: 'v', name: 'Brume', photo: '', optionsText: '', quantity: 1, note: ' ', owned: false, price: 5500 };
  assert.equal(giftError(p, [d]), null);
  assert.ok(giftError({ ...p, firstName: ' ' }, [d]));
  assert.ok(giftError(p, []));
  assert.ok(giftError({ ...p, phone: '12' }, [d]));
  assert.deepEqual(giftPayload([d]), [{ variantId: 'v', quantity: '1', note: '', owned: false }]);
  assert.deepEqual(giftPayload([{ ...d, variantId: '', name: ' Crayon ', photo: 'u/colis/a.jpg' }]), [{ name: 'Crayon', quantity: '1', note: '', photo: 'u/colis/a.jpg' }]);
  assert.equal(giftCanChange({ step: 'ready' }), true);
  assert.equal(giftCanChange({ step: 'out_for_delivery' }), false);
});

test('Base : réservé à l’admin, toujours à 0 F, jamais une vraie commande', () => {
  const sql = read('../../docs/sql/colis-offerts-admin.sql');
  for (const f of ['admin_gift_create', 'admin_gift_update', 'admin_gift_add_items', 'admin_gift_remove_item', 'admin_gift_cancel', 'admin_gift_orders', 'admin_gift_products']) {
    assert.match(sql.split(`function public.${f}(`)[1].split('end $f$')[0], /assert_admin\(\)/, f);
  }
  assert.match(sql, /not ezial_private\.promotion_is_collab\(o\.promotion_id\) then raise exception 'Colis introuvable/);
  assert.match(sql, /total_amount from public\.orders where id = p_order\) <> 0 then raise/);
  assert.ok(!/payment_status\s*=\s*'paid'|seller_transactions|insert into public\.supplier_payouts/.test(sql));
});

test('L’espace est dans le menu de l’admin, et les notes restent privées', () => {
  const layout = read('../pro/layouts/AdminLayout.tsx');
  assert.match(layout, /route: GIFTS_ROUTE, label: 'Collabs et concours'/);
  assert.match(layout, /<AdminGifts \/>/);
  assert.match(layout, /<AdminGiftDetail orderId=/);
  assert.match(read('./supabaseGifts.ts'), /reduceImageForUpload/);
});

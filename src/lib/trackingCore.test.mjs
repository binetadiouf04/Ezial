import test from 'node:test';
import assert from 'node:assert/strict';
import { toGa4, toMeta, itemsValue, isPrivateArea, isSensitivePath, sanitizePath, parseConsent, consentSignals, CURRENCY, isTrackablePurchase } from './trackingCore.ts';

const a = { id: 'EZ-EZI-0153', name: 'Veste perfecto', price: 16000, quantity: 2, category: 'vetements', subcategory: 'femme', shop: 'Ezial Boutique', variant: 'M / Noir' };
const b = { id: 'EZ-TIA-0001', name: 'Bague', price: 2500 };

test('devise XOF, montants entiers en FCFA, quantités', () => {
  assert.equal(CURRENCY, 'XOF');
  assert.equal(itemsValue([a, b]), 16000 * 2 + 2500);
  const g = toGa4({ type: 'add_to_cart', item: a });
  assert.equal(g.params.currency, 'XOF'); assert.equal(g.params.value, 32000);
  assert.deepEqual(g.params.items[0], { item_id: 'EZ-EZI-0153', item_name: 'Veste perfecto', price: 16000, quantity: 2, item_category: 'vetements', item_category2: 'femme', item_brand: 'Ezial Boutique', item_variant: 'M / Noir' });
  const m = toMeta({ type: 'add_to_cart', item: a });
  assert.equal(m.name, 'AddToCart'); assert.equal(m.params.currency, 'XOF'); assert.equal(m.params.value, 32000);
  assert.deepEqual(m.params.contents, [{ id: 'EZ-EZI-0153', quantity: 2, item_price: 16000 }]);
});
test('les 14 événements ont un équivalent GA4 et Meta', () => {
  const evs = [
    { type: 'view_item', item: a }, { type: 'view_item_list', listId: 'x', listName: 'X', items: [a, b] }, { type: 'select_item', listId: 'x', listName: 'X', item: a, index: 3 },
    { type: 'search', term: 'robe', resultCount: 4 }, { type: 'add_to_cart', item: a }, { type: 'remove_from_cart', item: a }, { type: 'view_cart', items: [a, b] },
    { type: 'add_to_wishlist', item: b }, { type: 'begin_checkout', items: [a] }, { type: 'add_shipping_info', items: [a], shippingTier: 'delivery' },
    { type: 'add_payment_info', items: [a], paymentType: 'wave' }, { type: 'purchase', transactionId: 'EZI-1', items: [a, b], shipping: 1500 },
    { type: 'sign_up', method: 'email' }, { type: 'login', method: 'email' },
  ];
  const names = evs.map((e) => toGa4(e).name);
  assert.deepEqual(names, ['view_item', 'view_item_list', 'select_item', 'search', 'add_to_cart', 'remove_from_cart', 'view_cart', 'add_to_wishlist', 'begin_checkout', 'add_shipping_info', 'add_payment_info', 'purchase', 'sign_up', 'login']);
  assert.deepEqual(evs.map((e) => toMeta(e).name), ['ViewContent', 'ViewItemList', 'SelectItem', 'Search', 'AddToCart', 'RemoveFromCart', 'ViewCart', 'AddToWishlist', 'InitiateCheckout', 'AddShippingInfo', 'AddPaymentInfo', 'Purchase', 'CompleteRegistration', 'Login']);
});
test('purchase : numéro de commande, valeur = articles, livraison à part, identifiant Meta pour éviter les doublons', () => {
  const g = toGa4({ type: 'purchase', transactionId: 'EZI-261222-000080', items: [a, b], shipping: 1500 });
  assert.equal(g.params.transaction_id, 'EZI-261222-000080'); assert.equal(g.params.value, 34500); assert.equal(g.params.shipping, 1500);
  assert.equal(toMeta({ type: 'purchase', transactionId: 'EZI-261222-000080', items: [a], shipping: 0 }).eventId, 'purchase-EZI-261222-000080');
});
test('aucune donnée personnelle dans les paramètres', () => {
  const json = JSON.stringify([toGa4({ type: 'purchase', transactionId: 'T', items: [a], shipping: 0 }), toMeta({ type: 'purchase', transactionId: 'T', items: [a], shipping: 0 })]);
  assert.ok(!/phone|email|first_name|last_name|address|telephone/i.test(json));
});
test('adresses : numéros de commande et jetons retirés, recherche conservée', () => {
  assert.equal(sanitizePath('/commande/EZI-261222-000080'), '/commande/:id');
  assert.equal(sanitizePath('/suivi/abc123?ref=zz'), '/suivi/:id');
  assert.equal(sanitizePath('/compte/commande/EZI-1/'), '/compte/commande/:id');
  assert.equal(sanitizePath('/abonnement/retour?ref=tok&x=1'), '/abonnement/retour');
  assert.equal(sanitizePath('/recherche?q=robe+noire&utm=1#top'), '/recherche?q=robe+noire');
  assert.equal(sanitizePath('/produit/veste?fbclid=AAA'), '/produit/veste');
  assert.equal(sanitizePath(''), '/');
});
test('espace privé et pages sensibles', () => {
  assert.equal(isPrivateArea('/pro'), true); assert.equal(isPrivateArea('/pro/seller/commandes'), true); assert.equal(isPrivateArea('/produit/pro-x'), false);
  for (const p of ['/commande/EZI-1', '/suivi/x', '/profil', '/compte/commandes', '/checkout', '/abonnement/retour', '/pro/admin']) assert.equal(isSensitivePath(p), true, p);
  for (const p of ['/', '/categorie/vetements', '/produit/veste', '/recherche?q=a', '/panier', '/boutique/ezial']) assert.equal(isSensitivePath(p), false, p);
});
test('consentement : refus par défaut, choix relu avec prudence', () => {
  assert.deepEqual(consentSignals(null), { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  const ok = parseConsent(JSON.stringify({ v: 1, analytics: true, marketing: false, at: '2026-12-22T00:00:00Z' }));
  assert.deepEqual(consentSignals(ok), { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  assert.equal(parseConsent('nimporte quoi'), null); assert.equal(parseConsent(null), null); assert.equal(parseConsent('{"v":2}'), null);
});

test('purchase : la valeur peut être le montant réellement payé hors livraison (réductions déduites)', () => {
  const e = { type: 'purchase', transactionId: 'EZI-9', items: [a, b], shipping: 1500, value: 30000 };
  assert.equal(toGa4(e).params.value, 30000);
  assert.equal(toMeta(e).params.value, 30000);
  assert.equal(toGa4({ ...e, value: undefined }).params.value, 34500);
});

test('achat compté aussi au retour de Wave / Orange Money, jamais pour une ancienne commande', () => {
  const now = Date.parse('2026-12-26T12:00:00Z'); const o = { paymentStatus: 'paid', orderStatus: 'confirmed', date: '2026-12-26T11:30:00Z' };
  assert.equal(isTrackablePurchase(o, now), true);
  assert.equal(isTrackablePurchase({ ...o, paymentStatus: 'pending' }, now), false);
  assert.equal(isTrackablePurchase({ ...o, orderStatus: 'cancelled' }, now), false);
  assert.equal(isTrackablePurchase({ ...o, date: '2026-12-25T11:30:00Z' }, now), false);
  assert.equal(isTrackablePurchase({ ...o, date: '' }, now), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLotOffers, lotOfferFor, lotOfferText } from './lotOfferCore.ts';

const raw = [{ id: 'o1', name: 'Lot soutiens-gorge', unitPrice: 2500,
  tiers: [{ qty: 6, price: 12500 }, { qty: 1, price: 2500 }, { qty: 2, price: 4500 }, { qty: 3, price: 7000 }],
  targets: [{ type: 'subcategory', ref: 'lingerie/soutiens-gorge' }] }];
const fmt = (n) => `${String(n).replace(/\B(?=(\d{3})+$)/g, ' ')} FCFA`;
const bra = { id: 'p1', shopId: 's1', category: 'lingerie', subcategory: 'soutiens-gorge', price: 2500 };

test('lecture des offres : paliers triés, données invalides ignorées', () => {
  const offers = parseLotOffers([...raw, { id: 5 }, null, { id: 'x', unitPrice: 0, tiers: [] }]);
  assert.equal(offers.length, 1);
  assert.deepEqual(offers[0].tiers.map((t) => t.qty), [1, 2, 3, 6]);
  assert.deepEqual(parseLotOffers('n’importe quoi'), []);
});
test('annonce : seulement boutique officielle, bonne sous-catégorie, prix de référence', () => {
  const offers = parseLotOffers(raw);
  assert.ok(lotOfferFor(bra, offers, true));
  assert.equal(lotOfferFor(bra, offers, false), null);
  assert.equal(lotOfferFor({ ...bra, price: 3000 }, offers, true), null);
  assert.equal(lotOfferFor({ ...bra, subcategory: 'slips-culottes' }, offers, true), null);
  assert.equal(lotOfferFor(bra, [{ ...offers[0], targets: [] }], true), null);
});
test('texte annoncé : sans le palier d’une pièce', () => {
  assert.equal(lotOfferText(parseLotOffers(raw)[0], fmt), '2 pour 4 500 FCFA · 3 pour 7 000 FCFA · 6 pour 12 500 FCFA');
});

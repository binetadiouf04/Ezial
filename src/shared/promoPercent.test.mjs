import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isDiscountedLine, promoCodeDiscount, percentCodeNote, promoMessageForDisplay,
  PERCENT_CODE_ALL_DISCOUNTED_MESSAGE, PERCENT_CODE_ALL_DISCOUNTED_SERVER_MESSAGE, PERCENT_CODE_PARTIAL_NOTE,
} from './promoPercent.js';

// Mêmes cas que supabase/tests/fournisseurs/tests36/10-promo-pourcentage.sql (serveur) :
// Parfum 5 000 en promotion à 4 000 ; Sac 20 000 à prix normal.
const parfum = { lineTotal: 4000, discounted: true };
const sac = { lineTotal: 20000, discounted: false };
const PCT10 = { kind: 'percent', value: 10 };

test('ligne déjà remisée = prix payé < prix d’origine', () => {
  assert.equal(isDiscountedLine({ unitPrice: 4000, originalUnitPrice: 5000 }), true);
  assert.equal(isDiscountedLine({ unitPrice: 5000, originalUnitPrice: 5000 }), false);
  assert.equal(isDiscountedLine({ unitPrice: 5000 }), false);
});

test('code % : seulement les lignes à prix normal', () => {
  const r = promoCodeDiscount(PCT10, [sac, parfum]);
  assert.deepEqual([r.ok, r.discount, r.eligibleAmount, r.excludedDiscounted], [true, 2000, 20000, true]);
  assert.equal(promoCodeDiscount(PCT10, [sac, { ...parfum, discounted: false, lineTotal: 5000 }]).discount, 2500);
});

test('code % : tous les articles déjà en promotion → explication', () => {
  const r = promoCodeDiscount(PCT10, [{ lineTotal: 8000, discounted: true }]);
  assert.equal(r.ok, false);
  assert.equal(r.message, PERCENT_CODE_ALL_DISCOUNTED_MESSAGE);
});

test('code fixe (EZI2500) inchangé, articles remisés compris', () => {
  assert.equal(promoCodeDiscount({ kind: 'fixed', value: 2500 }, [{ lineTotal: 8000, discounted: true }]).discount, 2500);
  assert.equal(promoCodeDiscount({ kind: 'fixed', value: 2500 }, [{ lineTotal: 1000, discounted: true }]).discount, 1000);
});

test('minimum sur tous les articles visés, plafond sur la remise', () => {
  assert.equal(promoCodeDiscount({ kind: 'percent', value: 10, minAmount: 30000 }, [sac, parfum]).ok, false);
  assert.equal(promoCodeDiscount({ kind: 'percent', value: 10, minAmount: 24000 }, [sac, parfum]).discount, 2000);
  assert.equal(promoCodeDiscount({ kind: 'percent', value: 50, maxDiscount: 3000 }, [sac, parfum]).discount, 3000);
});

test('lignes non visées par le code ignorées', () => {
  assert.equal(promoCodeDiscount(PCT10, [{ ...sac, targeted: false }, parfum]).message, PERCENT_CODE_ALL_DISCOUNTED_MESSAGE);
});

test('note et message affichés', () => {
  assert.equal(percentCodeNote('percent', [sac, parfum]), PERCENT_CODE_PARTIAL_NOTE);
  assert.equal(percentCodeNote('percent', [sac]), '');
  assert.equal(percentCodeNote('fixed', [parfum]), '');
  assert.equal(promoMessageForDisplay(PERCENT_CODE_ALL_DISCOUNTED_SERVER_MESSAGE), PERCENT_CODE_ALL_DISCOUNTED_MESSAGE);
  assert.equal(promoMessageForDisplay('Code promo invalide.'), 'Code promo invalide.');
});

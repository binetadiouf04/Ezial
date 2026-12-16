// Quotas de produits (Free 15, Ezial Plus 45) et versements automatiques des vendeurs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isProductLimitError, PRODUCT_LIMIT_DRAFT_MESSAGE } from './productLimitCore.ts';
import { AUTO_PAYOUT_TEXT } from './sellerPayoutCore.ts';
import { FREE_PRODUCT_LIMIT, PREMIUM_PRODUCT_LIMIT } from '../shared/plans.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('quotas : Free 15, Ezial Plus 45', () => {
  assert.equal(FREE_PRODUCT_LIMIT, 15);
  assert.equal(PREMIUM_PRODUCT_LIMIT, 45);
});

test('erreur de quota reconnue (nouveau et ancien message serveur)', () => {
  assert.ok(isProductLimitError('Impossible de créer le produit : Limite de 15 produits publiés atteinte. Enregistrez ce produit en brouillon ou mettez un autre produit hors ligne..'));
  assert.ok(isProductLimitError('Limite de produits publiés atteinte (10 maximum pour votre forfait actuel).'));
  assert.ok(!isProductLimitError('Limite de 8 médias atteinte.'));
  assert.ok(!isProductLimitError(undefined));
  assert.match(PRODUCT_LIMIT_DRAFT_MESSAGE, /brouillon/);
});

test('formulaire produit : propose le brouillon quand le quota est atteint', () => {
  const form = read('../pro/pages/seller/SellerProductForm.tsx');
  assert.match(form, /isProductLimitError/);
  assert.match(form, /limitDraftOffer/);
});

test('versements : plus aucune demande de versement côté vendeur', () => {
  const files = ['../pro/pages/seller/SellerFinances.tsx', '../pro/pages/seller/SellerPaymentsSection.tsx', './supabaseSellerFinances.ts',
    '../shared/infoPages.js', '../shared/becomeSeller.js'];
  for (const f of files) {
    const src = read(f);
    assert.doesNotMatch(src, /request_seller_payout|requestSellerPayout|Demander un paiement|demandez le paiement|demandez le versement/i, f);
  }
  assert.match(read('../pro/pages/seller/SellerFinances.tsx'), /AUTO_PAYOUT_TEXT/);
  assert.match(AUTO_PAYOUT_TEXT, /automatiquement/);
  assert.doesNotMatch(AUTO_PAYOUT_TEXT, /\d+ ?(h|heures?|jours?|minutes?)\b/, 'aucun délai non vérifié');
});

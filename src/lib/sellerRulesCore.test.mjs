// Tests des règles de vente et d'hygiène : fenêtre d'Ezial Pro (code pur),
// cohérence de la version avec la migration et de l'ancre de la page publique.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isSellerRulesRpcMissing, shouldShowSellerRules } from './sellerRulesCore.ts';
import {
  SELLER_RULES_VERSION, SELLER_RULES_HEADING, SELLER_RULES_SECTION, SELLER_RULES_HREF, SELLER_RULES_SUMMARY, SELLER_RULES_MARKDOWN,
} from '../shared/sellerRules.js';
import { getInfoPage, getInfoHeadings } from '../shared/infoPages.js';
import { slugify } from '../shared/markdown.js';

test('fenêtre affichée seulement si une boutique n\'a pas accepté la version en vigueur', () => {
  assert.equal(shouldShowSellerRules({ version: SELLER_RULES_VERSION, hasShop: true, accepted: false }, null), true);
  assert.equal(shouldShowSellerRules({ version: SELLER_RULES_VERSION, hasShop: true, accepted: true }, null), false);
  assert.equal(shouldShowSellerRules({ version: SELLER_RULES_VERSION, hasShop: false, accepted: false }, null), false);
});

test('migration absente, erreur ou réponse illisible : jamais de fenêtre', () => {
  for (const code of ['PGRST202', '42883']) {
    assert.equal(isSellerRulesRpcMissing({ code }), true, code);
    assert.equal(shouldShowSellerRules(null, { code }), false, code);
  }
  assert.equal(isSellerRulesRpcMissing({ message: 'Could not find the function public.my_seller_rules_status' }), true);
  assert.equal(isSellerRulesRpcMissing({ code: 'P0001', message: 'Aucune boutique' }), false);
  assert.equal(isSellerRulesRpcMissing(null), false);
  assert.equal(shouldShowSellerRules({ hasShop: true, accepted: false }, { code: '08006', message: 'réseau' }), false);
  for (const data of [null, undefined, 'x', 1, {}, { hasShop: true }, { hasShop: 'true', accepted: 'false' }]) {
    assert.equal(shouldShowSellerRules(data, null), false, JSON.stringify(data));
  }
});

test('version identique à celle de la migration SQL', () => {
  const sql = readFileSync(new URL('../../docs/sql/regles-vendeurs-acceptation.sql', import.meta.url), 'utf8');
  assert.match(sql, new RegExp(`select '${SELLER_RULES_VERSION}'::text`));
});

test('page publique : section présente dans les conditions générales, ancre du lien valide', () => {
  assert.equal(slugify(SELLER_RULES_HEADING), SELLER_RULES_SECTION);
  const page = getInfoPage('conditions-generales');
  const ids = getInfoHeadings(page).map((h) => h.id);
  assert.ok(ids.includes(SELLER_RULES_SECTION), 'section absente');
  assert.equal(SELLER_RULES_HREF, `/info/conditions-generales/?section=${SELLER_RULES_SECTION}`);
  assert.ok(getInfoPage('tarifs-vendeurs').markdown.includes(SELLER_RULES_HREF));
});

test('règle « contrefaçons interdites » : parfums, cosmétiques, sanctions réelles', () => {
  const text = SELLER_RULES_MARKDOWN;
  for (const s of ['contrefaçons sont interdites pour les parfums et les produits cosmétiques', 'parfums', 'cosmétiques', '« inspirés de »', 'faux emballages', 'retirer de la vente', 'récidive', 'suspendue']) {
    assert.ok(text.includes(s), s);
  }
  // L'interdiction ne vise QUE les parfums et les cosmétiques : les autres catégories (sacs…) ne sont pas concernées.
  assert.ok(text.includes('Pour les autres catégories (par exemple les sacs), cette interdiction ne s’applique pas.'));
  assert.ok(!SELLER_RULES_SUMMARY.some((r) => /autre produit d’une marque/.test(r)));
  assert.ok(SELLER_RULES_SUMMARY.length >= 3 && SELLER_RULES_SUMMARY.length <= 5);
  assert.ok(SELLER_RULES_SUMMARY.some((r) => r.startsWith('Contrefaçons interdites') && r.includes('parfum') && r.includes('cosmétique')));
});

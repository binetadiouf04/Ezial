import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL(`../pro/pages/admin/${f}`, import.meta.url), 'utf8');

test('promotion sans code : jamais activée sans confirmation claire', () => {
  const form = read('promotions/PromotionForm.tsx');
  assert.ok(form.includes('if (live && !f.code && !autoConfirmed)'));
  assert.ok(form.indexOf('if (live && !f.code && !autoConfirmed)') < form.indexOf('await saveAdminPromotion('), 'contrôle avant l’enregistrement');
  assert.ok(read('AdminPromotions.tsx').includes("pending.status === 'active' && !pending.promo.code"));
});

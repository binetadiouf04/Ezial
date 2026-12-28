import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('promotion : code obligatoire pour activer, dans le formulaire et dans la base', () => {
  const form = read('../pro/pages/admin/promotions/PromotionForm.tsx');
  const check = "if (live && !f.code && f.kind !== 'lot')";
  assert.ok(form.includes(check));
  assert.ok(form.indexOf(check) < form.indexOf('await saveAdminPromotion('), 'contrôle avant l’enregistrement');
  assert.ok(!form.includes('facultatif)" htmlFor="promo-code"'));
  assert.ok(form.includes("k !== 'test_price'"), '« Test interne » n’est plus proposé');
  assert.ok(read('../../docs/sql/promotion-code-obligatoire.sql').includes("new.status = 'active' and new.kind <> 'lot'"));
});

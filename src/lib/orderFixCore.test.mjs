import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { customerChanges, sizeOption, variantChoices, warnAfterItemChange } from './orderFixCore.ts';

test('nom et téléphone : seulement ce qui a changé', () => {
  const b = { firstName: 'Mamy', lastName: 'Gueye', phone: '+221770000000' };
  assert.equal(customerChanges(b, { ...b, firstName: 'Mamy ' }), null);
  assert.deepEqual(customerChanges(b, { ...b, phone: '78 000 00 00' }), { phone: '78 000 00 00' });
});

test('taille : bon choix repéré, rupture visible, taille actuelle marquée', () => {
  assert.equal(sizeOption({ Couleur: 'Noir', Taille: 'XL' }), 'Taille');
  assert.equal(sizeOption({ Pointure: '39' }), 'Pointure');
  assert.equal(sizeOption({}), null);
  const c = variantChoices([{ id: '1', attributes: { Taille: 'XL', Couleur: 'Noir' }, stock: '0' }, { id: '2', attributes: { Taille: 'L', Couleur: 'Noir' }, stock: 3 }], { Couleur: 'Noir', Taille: 'XL' });
  assert.deepEqual(c.map((x) => [x.label, x.stock, x.current]), [['XL · Noir', 0, true], ['L · Noir', 3, false]]);
  assert.match(warnAfterItemChange('El capo shop', false), /^Appelez El capo shop/);
  assert.match(warnAfterItemChange(null, true), /boutique est prévenue\. Le livreur/);
});

test('base : administration seulement, aucun montant modifié, article déjà récupéré refusé', () => {
  const sql = readFileSync(new URL('../../docs/sql/admin-corriger-commande.sql', import.meta.url), 'utf8');
  assert.equal(sql.match(/perform ezial_private\.assert_admin\(\);/g).length, 2);
  assert.match(sql, /revoke all on function [^;]+ from public, anon;/);
  assert.doesNotMatch(sql.match(/update public\.[^;]+;/g).join('\n'), /total_amount|unit_price|line_total|delivery_fee|driver_earning|net_amount|cost/);
  assert.match(sql, /Le livreur a déjà récupéré cet article/);
});

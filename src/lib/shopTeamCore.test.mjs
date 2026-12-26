// Équipe d'Ezial Boutique : pages visibles, choix valides, et garde-fous de la migration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canOpenSellerRoute, cleanSections, teamChoiceError, teamChoiceSummary } from './shopTeamCore.ts';

test('la propriétaire ouvre tout ; un membre, seulement ses pages', () => {
  for (const r of ['/seller', '/seller/finances', '/seller/boutique', '/seller/equipe']) assert.equal(canOpenSellerRoute(r, null), true, r);
  const s = ['commandes'];
  for (const r of ['/seller', '/seller/commandes', '/seller/commandes/abc', '/seller/commandes?x=1']) assert.equal(canOpenSellerRoute(r, s), true, r);
  for (const r of ['/seller/finances', '/seller/produits', '/seller/boutique', '/seller/equipe', '/seller/abonnement', '/admin']) assert.equal(canOpenSellerRoute(r, s), false, r);
  assert.equal(canOpenSellerRoute('/seller/produits/ajouter', ['produits']), true);
  assert.equal(canOpenSellerRoute('/seller/produits/selection', ['produits']), false);
  assert.equal(canOpenSellerRoute('/seller/commandes', []), false);
});

test('pages inconnues ignorées', () => {
  assert.deepEqual(cleanSections(['finances', 'boutique', 'commandes', 3]), ['commandes', 'finances']);
  assert.deepEqual(cleanSections(null), []);
});

test('choix : au moins une page, au moins un fournisseur', () => {
  const c = { sections: ['commandes'], allSuppliers: false, supplierIds: [], noSupplierItems: false };
  assert.match(teamChoiceError({ ...c, sections: [] }), /une page/);
  assert.match(teamChoiceError(c), /un fournisseur/);
  assert.equal(teamChoiceError({ ...c, supplierIds: ['a'] }), null);
  assert.equal(teamChoiceError({ ...c, noSupplierItems: true }), null);
  assert.equal(teamChoiceError({ ...c, sections: ['avis'] }), null);
  assert.equal(teamChoiceSummary({ ...c, sections: ['avis', 'commandes'], supplierIds: ['a', 'b'] }, new Map([['a', 'Dame Golden'], ['b', 'Dg Fashion']])), 'Commandes (Dame Golden, Dg Fashion) · Avis');
});

test('base : réservé à la boutique officielle, aucune donnée client ni prix dans les commandes d’un membre', () => {
  const sql = readFileSync('docs/sql/equipe-boutique.sql', 'utf8');
  assert.match(sql, /assert_team_owner\(\)[\s\S]{0,250}s\.is_official and s\.owner_id = \(select auth\.uid\(\)\)/);
  const fn = sql.slice(sql.indexOf('function public.team_orders()'), sql.indexOf('revoke all on function public.team_orders()'));
  assert.doesNotMatch(fn, /first_name|last_name|phone|address|neighborhood|price|total|email|delivery_code|pickup_code/);
  for (const m of sql.matchAll(/create or replace function public\.(\w+)\(/g)) assert.match(sql, new RegExp(`revoke all on function public\\.${m[1]}\\([^)]*\\) from public, anon;`), m[1]);
  assert.doesNotMatch(sql, /alter policy|drop policy (?!if exists team_)/);
});

test('envoi de l’invitation : jamais la clé serveur pour décider de l’accès', () => {
  const fn = readFileSync('supabase/functions/shop-team-invite/index.ts', 'utf8');
  assert.match(fn, /asUser\.rpc\('team_invite'/);
  assert.ok(fn.indexOf("asUser.rpc('team_invite'") < fn.indexOf('inviteUserByEmail('));
});

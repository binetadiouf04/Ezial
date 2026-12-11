// Boutiques supprimées : jamais dans les listes et filtres de l'administration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeletedShop, DELETED_SHOP_NAME } from './deletedShop.ts';

test('statut « deleted » ou nom anonymisé : boutique supprimée', () => {
  assert.equal(isDeletedShop({ status: 'deleted', name: 'X' }), true);
  assert.equal(isDeletedShop({ status: 'suspended', name: DELETED_SHOP_NAME }), true);
});

test('boutique active, brouillon ou suspendue avec un vrai nom : conservée', () => {
  for (const status of ['active', 'draft', 'suspended', 'paused']) assert.equal(isDeletedShop({ status, name: 'Kimo.Taar' }), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isOldLoginLink, parseEmailLink } from './emailLink.ts';

const T = 'pkce_793016f9236635c299eed87e31c823403b8605ab';
test('liens d’e-mail directs : types connus et jeton bien formé seulement', () => {
  for (const type of ['invite', 'magiclink', 'signup', 'recovery']) assert.deepEqual(parseEmailLink(`#token_hash=${T}&type=${type}`), { tokenHash: T, type });
  for (const bad of ['', '#/produit/x', `#token_hash=${T}`, `#token_hash=${T}&type=email_change`, '#token_hash=court&type=invite', `#token_hash=${T}<script>&type=invite`, `#access_token=a&type=invite`]) assert.equal(parseEmailLink(bad), null, bad);
});
test('ancien lien de connexion reconnu, jamais les autres', () => {
  assert.equal(isOldLoginLink('#access_token=a.b.c&refresh_token=r&type=magiclink'), true);
  assert.equal(isOldLoginLink('#access_token=a.b.c&type=signup'), false);
  assert.equal(isOldLoginLink('#type=magiclink'), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deviceAction, parseAccounts, withAccount, withoutAccount } from './pushDeviceCore.ts';

test('comptes de l’appareil : ancien format conservé, plusieurs comptes, contenu abîmé ignoré', () => {
  assert.deepEqual(parseAccounts(null), []);
  assert.deepEqual(parseAccounts('compte-a'), ['compte-a']);
  assert.deepEqual(parseAccounts('["a","b",3,""]'), ['a', 'b']);
  assert.deepEqual(parseAccounts('[abîmé'), []);
  // Un essai avec un compte acheteuse ne fait plus oublier la boutique.
  const list = withAccount(parseAccounts('boutique'), 'acheteuse');
  assert.deepEqual(list, ['acheteuse', 'boutique']);
  assert.deepEqual(withAccount(list, 'boutique'), ['boutique', 'acheteuse']);
  assert.deepEqual(withoutAccount(list, 'acheteuse'), ['boutique']);
  assert.equal(withAccount(['1', '2', '3', '4', '5', '6'], '7').length, 6);
});

test('à l’ouverture : réinscription seulement pour un compte qui a activé, avec autorisation', () => {
  const s = (o) => deviceAction({ permission: 'granted', activatedHere: true, hasSubscription: true, registered: true, ...o });
  assert.equal(s({}), 'none');
  assert.equal(s({ registered: false }), 'save', 'reconnexion après une déconnexion');
  assert.equal(s({ hasSubscription: false, registered: false }), 'resubscribe', 'inscription effacée par iOS');
  assert.equal(s({ activatedHere: false }), 'remember');
  assert.equal(s({ activatedHere: false, registered: false }), 'none', 'autre compte sur un appareil partagé');
  assert.equal(s({ activatedHere: false, hasSubscription: false, registered: false }), 'none');
  assert.equal(s({ registered: null }), 'none', 'réseau coupé : on ne conclut rien');
  for (const permission of ['default', 'denied']) assert.equal(s({ permission, registered: false }), 'none');
});

test('envoi : la réponse d’Apple / Google est gardée, sans adresse ni clé d’appareil', () => {
  const src = readFileSync(new URL('../../supabase/functions/send-push/index.ts', import.meta.url), 'utf8');
  assert.ok(src.includes("urgency: 'high'"));
  assert.ok(src.includes('JSON.stringify({ ok: true, devices })'));
  assert.ok(!/return \{[^}]*(endpoint|p256dh|auth)[^}]*status/.test(src));
});

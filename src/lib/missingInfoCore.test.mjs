import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { optionWord, joinFrench, missingOptionsMessage, missingLocationMessage, fieldErrorsMessage, REQUIRED_FIELD } from './missingInfoCore.ts';

test('options manquantes : le message nomme exactement ce qu’il faut choisir', () => {
  assert.equal(missingOptionsMessage(['Taille']), 'Choisissez la taille pour continuer.');
  assert.equal(missingOptionsMessage(['Taille', 'Couleur']), 'Choisissez la taille et la couleur pour continuer.');
  assert.equal(missingOptionsMessage(['Pointure', 'Couleur / Imprimé']), 'Choisissez la pointure et la couleur pour continuer.');
  assert.equal(missingOptionsMessage(['Motif / Imprimé']), 'Choisissez le motif pour continuer.');
  assert.equal(missingOptionsMessage([], true), 'Indiquez votre tour de taille pour continuer.');
  assert.equal(missingOptionsMessage(['Couleur'], true), 'Choisissez la couleur et indiquez votre tour de taille pour continuer.');
  assert.equal(missingOptionsMessage([]), null);
  assert.equal(optionWord('Senteur'), 'la senteur');
  assert.equal(optionWord('Finesse'), 'l’option «\u00a0Finesse\u00a0»');
  assert.equal(joinFrench(['a', 'b', 'c']), 'a, b et c');
});

test('adresse manquante : la solution dépend de la réponse du téléphone', () => {
  assert.match(missingLocationMessage('idle'), /Ma position.*Chercher une adresse/);
  assert.match(missingLocationMessage('denied'), /Chercher une adresse/);
  assert.doesNotMatch(missingLocationMessage('denied'), /Ma position/);
  assert.match(missingLocationMessage('unsupported'), /Chercher une adresse/);
  assert.match(missingLocationMessage('requesting'), /Un instant/);
});

test('coordonnées : les champs vides sont nommés, une erreur de format garde son message', () => {
  assert.equal(fieldErrorsMessage({ firstName: REQUIRED_FIELD, phone: REQUIRED_FIELD }), 'Il manque votre prénom et votre téléphone.');
  assert.equal(fieldErrorsMessage({ email: 'Adresse email invalide.' }), 'Adresse email invalide.');
  assert.equal(fieldErrorsMessage({}), null);
});

test('aucun bouton muet : « Continuer » et « Ajouter au panier » expliquent toujours ce qui manque', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const checkout = read('../pages/CheckoutPage.tsx');
  assert.doesNotMatch(checkout, /disabled=\{hasDeliveryShops && !location\}/);
  assert.match(checkout, /e\.location = missingLocationMessage\(locationStatus\)/);
  const product = read('../pages/ProductPage.tsx');
  assert.doesNotMatch(product, /disabled=\{fabricQtyInvalid\}/);
  assert.match(product, /missingOptionsMessage\(/);
  assert.doesNotMatch(read('../pages/CartPage.tsx'), /disabled=\{hasMockItem \|\| missingWaist/);
});

test('quartier : jamais choisi d’office, demandé par son nom quand il manque', async () => {
  const { readFileSync } = await import('node:fs');
  const { fieldErrorsMessage, REQUIRED_FIELD } = await import('./missingInfoCore.ts');
  assert.equal(fieldErrorsMessage({ quartier: REQUIRED_FIELD }), 'Il manque votre quartier.');
  for (const f of ['../pages/CheckoutPage.tsx', '../pages/ProfilePage.tsx']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /quartier: 'Plateau'|\?\? 'Plateau'|quartiers\[0\]/, f);
  }
});

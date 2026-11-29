import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretSupplierReply, extractSlot } from './supplierReply.ts';

const r = (s) => interpretSupplierReply(s);

test('réponses nettes « disponible »', () => {
  for (const s of ['Oui', 'oui dispo', 'Disponible', 'ok', 'Waaw', 'am na', 'C\'est bon, disponible demain 10h', 'Yes']) {
    const x = r(s); assert.equal(x.intent, 'available', s); assert.equal(x.confidence, 'high', s);
  }
});

test('réponses nettes « indisponible »', () => {
  for (const s of ['Non', 'pas disponible', 'Plus en stock', 'Déedéet', 'dafa jeex', 'amul', 'rupture de stock']) {
    const x = r(s); assert.equal(x.intent, 'unavailable', s); assert.equal(x.confidence, 'high', s);
  }
});

test('au moindre doute : ambigu, jamais de confiance élevée', () => {
  for (const s of [
    'Peut-être, je regarde', 'je vérifie et je te dis', 'dispo ?', 'oui mais seulement 1', 'oui sauf la taille M', 'non mais demain oui',
    'oui non', 'disponible par contre le prix a changé', 'Bonjour', '', '   ', '👍', 'Attends un instant', 'il reste que 2',
  ]) {
    const x = r(s); assert.notEqual(x.confidence, 'high', `« ${s} » ne doit jamais être confiant`); assert.ok(['ambiguous', 'slot_only'].includes(x.intent), s);
  }
});

test('un créneau seul n\'est jamais une confirmation', () => {
  const x = r('demain 10h'); assert.equal(x.intent, 'slot_only'); assert.equal(x.confidence, 'low');
});

test('extraction du créneau', () => {
  assert.equal(extractSlot('oui dispo, passez demain à 10h'), 'demain 10h');
  assert.equal(extractSlot('jeudi 14h30'), 'jeudi 14h30');
  assert.equal(extractSlot('ok'), null);
});

test('entrée hostile ou très longue : pas d\'erreur', () => {
  assert.doesNotThrow(() => r('a'.repeat(100000)));
  assert.doesNotThrow(() => r(null));
  assert.equal(r('<script>oui</script>').confidence, 'high'); // contenu traité comme du texte, jamais exécuté
});

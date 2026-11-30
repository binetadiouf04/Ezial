import test from 'node:test';
import assert from 'node:assert/strict';
import { entryKey, isRestorablePath, loadEntryPosition, restoreStep, saveEntryPosition } from './historyScrollCore.ts';

const mem = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };

test('la place est retrouvée par entrée d\'historique (rang + adresse)', () => {
  const s = mem();
  saveEntryPosition(s, entryKey(2, '/categorie/mode'), 1830.4);
  assert.equal(loadEntryPosition(s, entryKey(2, '/categorie/mode')), 1830);
  assert.equal(loadEntryPosition(s, entryKey(2, '/recherche?q=robe')), null, 'autre adresse, même rang : rien');
  assert.equal(loadEntryPosition(s, entryKey(3, '/categorie/mode')), null, 'même adresse, autre rang : rien (nouvelle arrivée en haut)');
});

test('position nulle, négative ou invalide : rien à restaurer', () => {
  const s = mem();
  saveEntryPosition(s, 'a', 0);
  saveEntryPosition(s, 'b', -5);
  saveEntryPosition(s, 'c', NaN);
  assert.equal(loadEntryPosition(s, 'a'), null);
  assert.equal(loadEntryPosition(s, 'b'), null);
  assert.equal(loadEntryPosition(s, 'c'), null);
});

test('la mémoire est bornée', () => {
  const s = mem();
  for (let i = 0; i < 100; i += 1) saveEntryPosition(s, entryKey(i, '/p' + i), 100 + i);
  assert.equal(loadEntryPosition(s, entryKey(0, '/p0')), null);
  assert.equal(loadEntryPosition(s, entryKey(99, '/p99')), 199);
});

test('stockage indisponible : aucune erreur', () => {
  const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.doesNotThrow(() => saveEntryPosition(broken, 'k', 10));
  assert.equal(loadEntryPosition(broken, 'k'), null);
});

test('paiement et espace pro jamais restaurés', () => {
  assert.equal(isRestorablePath('/checkout'), false);
  assert.equal(isRestorablePath('/commande/abc'), false);
  assert.equal(isRestorablePath('/pro/vendeur'), false);
  assert.equal(isRestorablePath('/'), true);
  assert.equal(isRestorablePath('/compte/commandes'), true);
  assert.equal(isRestorablePath('/recherche?q=a'), true);
});

test('restauration : attend que la page soit assez haute, puis se place', () => {
  assert.deepEqual(restoreStep({ target: 2000, docHeight: 900, viewport: 800, current: 0 }), { scrollTo: 100, reached: false });
  assert.deepEqual(restoreStep({ target: 2000, docHeight: 3000, viewport: 800, current: 100 }), { scrollTo: 2000, reached: false });
  assert.deepEqual(restoreStep({ target: 2000, docHeight: 3000, viewport: 800, current: 2000 }), { scrollTo: null, reached: true });
  assert.deepEqual(restoreStep({ target: 2000, docHeight: 3000, viewport: 800, current: 1500 }).scrollTo, 2000, 'dérive (images) : on se replace');
});

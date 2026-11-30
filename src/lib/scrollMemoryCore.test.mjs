import test from 'node:test';
import assert from 'node:assert/strict';
import { savePosition, markReturning, takeReturnPosition } from './scrollMemoryCore.ts';

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }; };

test('retour depuis une fiche : la place est restaurée une seule fois', () => {
  const s = mem();
  savePosition(s, 'produits', 2417.6);
  markReturning(s, 'produits');
  assert.equal(takeReturnPosition(s, 'produits'), 2418);
  assert.equal(takeReturnPosition(s, 'produits'), null, 'le drapeau est consommé : second affichage en haut');
});

test('arrivée normale (menu) : en haut, et l\'ancienne position est oubliée', () => {
  const s = mem();
  savePosition(s, 'produits', 900);
  assert.equal(takeReturnPosition(s, 'produits'), null);
  markReturning(s, 'produits');
  assert.equal(takeReturnPosition(s, 'produits'), null, 'position effacée à l\'arrivée normale');
});

test('listes indépendantes', () => {
  const s = mem();
  savePosition(s, 'a', 100); savePosition(s, 'b', 700); markReturning(s, 'b');
  assert.equal(takeReturnPosition(s, 'a'), null);
  assert.equal(takeReturnPosition(s, 'b'), 700);
});

test('valeurs invalides et stockage indisponible : jamais d\'erreur', () => {
  const s = mem();
  savePosition(s, 'k', NaN); savePosition(s, 'k', -5);
  markReturning(s, 'k');
  assert.equal(takeReturnPosition(s, 'k'), null);
  const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
  assert.doesNotThrow(() => { savePosition(broken, 'k', 10); markReturning(broken, 'k'); takeReturnPosition(broken, 'k'); });
});

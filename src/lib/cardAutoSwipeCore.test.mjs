import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardSlides, nextSlideIndex, prevSlideIndex, swipeDirection, shouldAutoSwipe, pickNextCard,
  MAX_CARD_SLIDES, SPOTLIGHT_SWAP_MS, HANDOVER_PAUSE_MS, shouldStopAfter,
} from './cardAutoSwipeCore.ts';

test('photos de la carte : première = photo affichée aujourd\'hui, vidéos exclues, 4 au plus', () => {
  const product = {
    thumbnailUrl: 't0',
    images: ['i0', 'i1', 'i2', 'i3', 'i4', 'i5'],
    media: [
      { url: 'i0', type: 'image', thumbnailUrl: 't0' },
      { url: 'v1', type: 'video' },
      { url: 'i1', type: 'image', thumbnailUrl: 't1' },
      { url: 'i2', type: 'image' },
      { url: 'i3', type: 'image', thumbnailUrl: 't3' },
      { url: 'i4', type: 'image', thumbnailUrl: 't4' },
    ],
  };
  const slides = cardSlides(product);
  assert.deepEqual(slides, ['t0', 't1', 'i2', 't3']);
  assert.equal(slides.length, MAX_CARD_SLIDES);
  assert.ok(!slides.includes('v1'));
});

test('sans media (catalogue statique) : images, sans miniature', () => {
  assert.deepEqual(cardSlides({ images: ['a', 'b', 'c'] }), ['a', 'b', 'c']);
  assert.deepEqual(cardSlides({ images: ['a', 'b'], thumbnailUrl: 'ta' }), ['ta', 'b']);
});

test('une seule photo, doublons, valeurs vides : jamais de défilement inutile', () => {
  assert.deepEqual(cardSlides({ images: ['a'] }), ['a']);
  assert.deepEqual(cardSlides({ images: ['a', 'a', '', null, '  '] }), ['a']);
  assert.deepEqual(cardSlides({ images: [] }), []);
  assert.deepEqual(cardSlides({}), []);
  assert.deepEqual(cardSlides({ images: ['a'], media: [{ url: 'a', type: 'image' }, { url: 'v', type: 'video' }] }), ['a']);
});

test('index suivant : cycle, photos en échec sautées', () => {
  assert.equal(nextSlideIndex(0, 3), 1);
  assert.equal(nextSlideIndex(2, 3), 0);
  assert.equal(nextSlideIndex(0, 4, new Set([1, 2])), 3);
  assert.equal(nextSlideIndex(3, 4, new Set([0])), 1);
  assert.equal(nextSlideIndex(0, 3, new Set([1, 2])), 0, 'aucune autre photo : on reste');
  assert.equal(nextSlideIndex(0, 1), 0);
  assert.equal(nextSlideIndex(7, 3), 1, 'index hors bornes ramené à 0');
});

test('conditions : visible, onglet visible, pas de pause, pas de mouvement réduit', () => {
  const ok = { slideCount: 3, visible: true, pageVisible: true, paused: false, reducedMotion: false };
  assert.equal(shouldAutoSwipe(ok), true);
  assert.equal(shouldAutoSwipe({ ...ok, slideCount: 1 }), false);
  assert.equal(shouldAutoSwipe({ ...ok, visible: false }), false);
  assert.equal(shouldAutoSwipe({ ...ok, pageVisible: false }), false);
  assert.equal(shouldAutoSwipe({ ...ok, paused: true }), false);
  assert.equal(shouldAutoSwipe({ ...ok, reducedMotion: true }), false);
});

test('un seul tour des photos, puis la carte reste sur la photo principale', () => {
  assert.equal(shouldStopAfter(0, 0, 3), false, 'pas encore commencé');
  assert.equal(shouldStopAfter(2, 2, 3), false, 'en cours de tour');
  assert.equal(shouldStopAfter(3, 0, 3), true, 'revenue à la principale après un tour');
  assert.equal(shouldStopAfter(5, 0, 1), false, 'une seule photo : rien à faire');
});

test('une seule carte à la fois : la plus haute, puis la plus à gauche de sa rangée', () => {
  assert.equal(pickNextCard([]), null);
  assert.equal(pickNextCard([
    { key: 'bas', top: 600, left: 10 },
    { key: 'haut-droite', top: 100, left: 200 },
    { key: 'haut-gauche', top: 110, left: 10 },
  ]), 'haut-gauche', 'même rangée (10 px d écart) : la plus à gauche');
  assert.equal(pickNextCard([{ key: 'a', top: Number.NaN, left: 0 }, { key: 'b', top: 50, left: 0 }]), 'b');
});

test('rythme rapide mais une carte à la fois : 1,3 s par photo, passage de main court', () => {
  assert.ok(SPOTLIGHT_SWAP_MS >= 1000 && SPOTLIGHT_SWAP_MS <= 1600);
  assert.ok(HANDOVER_PAUSE_MS >= 200 && HANDOVER_PAUSE_MS <= 800);
});

test('glissement à la main : horizontal seulement, sens correct', () => {
  assert.equal(swipeDirection(-60, 5), 'next', 'vers la gauche : photo suivante');
  assert.equal(swipeDirection(60, -8), 'prev', 'vers la droite : photo précédente');
  assert.equal(swipeDirection(-20, 0), null, 'trop court : simple appui (ouvre la fiche)');
  assert.equal(swipeDirection(-50, 80), null, 'surtout vertical : défilement de la page');
  assert.equal(swipeDirection(Number.NaN, 0), null);
});

test('photo précédente : cycle à l envers, photos en échec sautées', () => {
  assert.equal(prevSlideIndex(0, 3), 2);
  assert.equal(prevSlideIndex(2, 3), 1);
  assert.equal(prevSlideIndex(0, 4, new Set([3])), 2);
  assert.equal(prevSlideIndex(0, 1), 0);
});

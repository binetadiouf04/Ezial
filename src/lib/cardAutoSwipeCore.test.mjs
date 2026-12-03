import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashId, swipeTiming, cardSlides, nextSlideIndex, spacingDelay, shouldAutoSwipe,
  MAX_CARD_SLIDES, MIN_INTERVAL_MS, MAX_INTERVAL_MS, MAX_START_OFFSET_MS, MIN_GLOBAL_GAP_MS, shouldStopAfter,
} from './cardAutoSwipeCore.ts';

test('rythme et décalage : stables pour un même produit, dans les bornes', () => {
  const a = swipeTiming('3f1c2e7a-0000-4000-8000-000000000001');
  assert.deepEqual(swipeTiming('3f1c2e7a-0000-4000-8000-000000000001'), a, 'déterministe');
  for (let i = 0; i < 500; i++) {
    const { intervalMs, startDelayMs } = swipeTiming(`produit-${i}`);
    assert.ok(intervalMs >= MIN_INTERVAL_MS && intervalMs <= MAX_INTERVAL_MS, `intervalle ${intervalMs}`);
    assert.ok(startDelayMs >= intervalMs && startDelayMs < intervalMs + MAX_START_OFFSET_MS, `départ ${startDelayMs}`);
    assert.ok(Number.isInteger(intervalMs) && Number.isInteger(startDelayMs));
  }
  assert.equal(hashId(''), hashId(''));
  assert.doesNotThrow(() => swipeTiming(undefined));
});

test('des cartes voisines ne changent pas de photo en bloc', () => {
  // 12 cartes d'une grille : premiers changements tous différents.
  const starts = Array.from({ length: 12 }, (_, i) => swipeTiming(`p${i + 1}`).startDelayMs);
  assert.equal(new Set(starts).size, starts.length);
  const intervals = Array.from({ length: 12 }, (_, i) => swipeTiming(`p${i + 1}`).intervalMs);
  assert.ok(new Set(intervals).size > 6, 'rythmes variés');
});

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

test('écart minimal entre deux changements, toutes cartes confondues', () => {
  assert.equal(spacingDelay(1000, null, 450), 0);
  assert.equal(spacingDelay(1000, 900, 450), 350);
  assert.equal(spacingDelay(1000, 500, 450), 0);
  assert.equal(spacingDelay(1000, 2000, 450), 0, 'horloge en arrière : jamais bloqué');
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

test('rythme calme : 9 à 13 s par carte, 3 s au moins entre deux changements sur tout l écran', () => {
  assert.ok(MIN_INTERVAL_MS >= 9000 && MAX_INTERVAL_MS <= 13000);
  assert.ok(MIN_GLOBAL_GAP_MS >= 3000);
});

test('un seul tour des photos, puis la carte reste sur la photo principale', () => {
  assert.equal(shouldStopAfter(0, 0, 3), false, 'pas encore commencé');
  assert.equal(shouldStopAfter(2, 2, 3), false, 'en cours de tour');
  assert.equal(shouldStopAfter(3, 0, 3), true, 'revenue à la principale après un tour');
  assert.equal(shouldStopAfter(5, 0, 1), false, 'une seule photo : rien à faire');
});

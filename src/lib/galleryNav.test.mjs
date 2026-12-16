// Tests de la navigation de la galerie produit (code pur) et garde-fous sur les
// composants : aucun défilement automatique, vidéo muette chargée à la lecture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wrapIndex, swipeStep, keyStep, GALLERY_SWIPE_MIN_PX } from './galleryNav.ts';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
// Code sans les commentaires (les commentaires peuvent citer les mots interdits).
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

test('wrapIndex boucle dans les deux sens', () => {
  assert.equal(wrapIndex(0, 4), 0);
  assert.equal(wrapIndex(4, 4), 0);
  assert.equal(wrapIndex(-1, 4), 3);
  assert.equal(wrapIndex(5, 4), 1);
  assert.equal(wrapIndex(-9, 4), 3);
});

test('wrapIndex sans média ou valeurs invalides renvoie 0', () => {
  assert.equal(wrapIndex(3, 0), 0);
  assert.equal(wrapIndex(NaN, 3), 0);
  assert.equal(wrapIndex(1, NaN), 0);
});

test('swipeStep : doigt vers la gauche = suivant, vers la droite = précédent', () => {
  assert.equal(swipeStep(-80, 5), 1);
  assert.equal(swipeStep(80, -5), -1);
});

test('swipeStep ignore un geste court ou surtout vertical (défilement de la page)', () => {
  assert.equal(swipeStep(GALLERY_SWIPE_MIN_PX - 1, 0), 0);
  assert.equal(swipeStep(-60, 120), 0);
  assert.equal(swipeStep(60, -61), 0);
  assert.equal(swipeStep(NaN, 0), 0);
  assert.equal(swipeStep(GALLERY_SWIPE_MIN_PX, 0), -1);
});

test('keyStep : seules les flèches gauche/droite naviguent', () => {
  assert.equal(keyStep('ArrowLeft'), -1);
  assert.equal(keyStep('ArrowRight'), 1);
  assert.equal(keyStep('ArrowUp'), 0);
  assert.equal(keyStep('Enter'), 0);
});

test('galerie : aucun défilement automatique (ni minuterie, ni passage auto en fin de vidéo)', () => {
  const gallery = code(read('../components/ProductGallery.tsx'));
  const video = code(read('../components/ProductVideo.tsx'));
  for (const src of [gallery, video]) {
    assert.doesNotMatch(src, /setInterval|setTimeout|requestAnimationFrame/);
    assert.doesNotMatch(src, /autoPlay|\bloop\b/);
  }
  // La fin de la vidéo ne change jamais de média.
  assert.doesNotMatch(video, /onEnded=\{[^}]*(goTo|setActive|onNext)/);
  assert.doesNotMatch(gallery, /onEnded/);
});

test('vidéo : muette, inline, preload none, adresse donnée seulement à la lecture', () => {
  const video = code(read('../components/ProductVideo.tsx'));
  assert.match(video, /\bmuted\b/);
  assert.match(video, /playsInline/);
  assert.match(video, /preload="none"/);
  // Aucun attribut src sur l'élément <video> : l'adresse est posée dans play().
  const videoTag = video.slice(video.indexOf('<video'), video.indexOf('/>', video.indexOf('<video')));
  assert.doesNotMatch(videoTag, /\ssrc=/);
  assert.match(video, /video\.src = src/);
  assert.match(video, /poster=/);
});

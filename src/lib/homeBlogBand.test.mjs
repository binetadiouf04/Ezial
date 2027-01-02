// Rubrique blog de l'accueil (demande du 2 janv. 2027) : sur une bande de couleur, avant la beauté, jamais seule
// au-dessus du pied de page ; aucune bande vide sans article publié.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const home = readFileSync(new URL('../pages/HomePage.tsx', import.meta.url), 'utf8');
const blog = readFileSync(new URL('../components/BlogHighlights.tsx', import.meta.url), 'utf8');

test('accueil : le blog est sur une bande, entre les bijoux et la beauté', () => {
  const at = home.indexOf('<BlogHighlights');
  assert.ok(at > home.indexOf('title="Bijoux & accessoires"'));
  assert.ok(at < home.indexOf('title="Beauté & parfumerie"'));
  assert.match(home, /<BlogHighlights className=\{bandClass\((\d)\)\} fadeFrom=\{BAND_FADE\[\1\]\}/);
  assert.equal(home.split('<BlogHighlights').length, 2);
});

test('accueil : sans article publié, rien ne s\'affiche', () => {
  assert.match(blog, /if \(posts\.length === 0\) return null;/);
});

test('accueil : dès 2 articles, une ligne horizontale à faire glisser', () => {
  assert.match(blog, /posts\.length === 1 \?[\s\S]*<SwipeRow fadeFrom=\{fadeFrom\} auto=\{false\}>[\s\S]*<BlogSwipeCard/);
  assert.doesNotMatch(blog, /grid-cols-1/);
});

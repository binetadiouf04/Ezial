// Page du blog : dernier article en grand, une ligne par rubrique d'au moins 2 articles, aucun article oublié.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOG_ROW_MAX, buildBlogSections } from './blogSections.ts';

const post = (id, cat) => ({ id, category: cat ? { id: cat } : null });
const cats = [{ id: 'parfums' }, { id: 'beaute' }, { id: 'mode' }];
const ids = (list) => list.map((p) => p.id);

test('un seul article, ou un par rubrique : liste simple', () => {
  assert.equal(buildBlogSections([], cats), null);
  assert.equal(buildBlogSections([post('a', 'parfums')], cats), null);
  assert.equal(buildBlogSections([post('a', 'parfums'), post('b', 'mode')], cats), null);
});

test('une ligne dès 2 articles ; le dernier article n’est répété que si la ligne serait trop courte', () => {
  const two = buildBlogSections([post('a', 'parfums'), post('b', 'parfums')], cats);
  assert.deepEqual(ids(two.rows[0].posts), ['a', 'b']);
  const three = buildBlogSections([post('a', 'parfums'), post('b', 'parfums'), post('c', 'parfums')], cats);
  assert.equal(three.featured.id, 'a');
  assert.deepEqual(ids(three.rows[0].posts), ['b', 'c']);
});

test('ordre des rubriques respecté, aucun article perdu', () => {
  const posts = [post('a', 'mode'), post('b', 'parfums'), post('c', 'parfums'), post('d', 'beaute'), post('e', null)];
  const s = buildBlogSections(posts, cats);
  assert.deepEqual(s.rows.map((r) => r.category.id), ['parfums']);
  assert.deepEqual(ids(s.others), ['d', 'e']);
  const shown = new Set([s.featured.id, ...s.rows.flatMap((r) => ids(r.posts)), ...ids(s.others)]);
  assert.equal(shown.size, posts.length);
});

test('ligne limitée, le reste est dans « Tout voir »', () => {
  const s = buildBlogSections(Array.from({ length: 20 }, (_, i) => post(String(i), 'mode')), cats);
  assert.equal(s.rows[0].posts.length, BLOG_ROW_MAX);
});

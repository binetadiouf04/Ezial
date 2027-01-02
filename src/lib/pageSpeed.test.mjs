// Vitesse et stabilité (demande de la personne, 2 janv. 2027) : outils de mesure après les produits, aucun saut de page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addPreloads, chunksFor, pageNameFor } from '../../scripts/seo/page-preload.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const html = read('index.html');
const consent = html.match(/<script>(\(function\(w\)\{[\s\S]*?)<\/script>/)[1];

function run(pathname, readyState = 'loading', hostname = 'ezial.net') {
  const timers = []; const listeners = {};
  const w = {
    location: { pathname, hostname }, localStorage: { getItem: () => null }, document: { readyState },
    setTimeout: (f, ms) => timers.push([ms, f]), addEventListener: (n, f) => { listeners[n] = f; },
  };
  new Function('window', consent)(w);
  return { w, timers, listeners };
}

test('les fichiers de mesure attendent la page, 6 secondes au plus, et ne partent qu’une fois', () => {
  const { w, timers, listeners } = run('/produit/x/');
  let n = 0; w.ezTags(() => { n += 1; });
  assert.equal(n, 0);
  listeners.load();
  assert.deepEqual(timers.map((t) => t[0]), [6000, 2000]);
  timers.forEach((t) => t[1]());
  assert.equal(n, 1);
});

test('aucune attente sur le paiement et les commandes : un achat est toujours compté', () => {
  for (const p of ['/checkout', '/commande/EZI-1', '/suivi/EZI-1', '/abonnement/retour']) {
    const { w } = run(p); let n = 0; w.ezTags(() => { n += 1; });
    assert.equal(n, 1, p);
  }
});

test('les trois balises passent par cette attente', () => {
  assert.equal(html.match(/ezTags\(function\(\)\{/g).length, 3);
});

test('le pied de page reste hors de l’écran pendant le chargement', () => {
  assert.match(read('src/App.tsx'), /catalogLoading \? ' min-h-screen'/);
  assert.match(read('src/pages/ProductPage.tsx'), /if \(loading\) return <div className="container-pro min-h-screen/);
  assert.match(read('src/pages/HomePage.tsx'), /DiscoverPlaceholder tiles=/);
});

test('préchargement : le code de la page et ses dépendances, jamais le code principal', () => {
  const code = {
    'ProductPage-AbCd1234.js': 'import{a}from"./index-Zz.js";import{b}from"./shared-Qq112233.js";',
    'shared-Qq112233.js': 'import"./other-1.js";', 'other-1.js': '',
  };
  const files = [...Object.keys(code), 'index-Zz.js', 'SimilarProductsPage-AbCd1234.js'];
  assert.equal(pageNameFor('/produit/x/index.html'), 'ProductPage');
  assert.equal(pageNameFor('/blog/categorie/a/index.html'), 'BlogCategoryPage');
  assert.equal(pageNameFor('/info/a/index.html'), null);
  const out = chunksFor('ProductPage', files, (f) => code[f]);
  assert.deepEqual(out, ['ProductPage-AbCd1234.js', 'shared-Qq112233.js', 'other-1.js']);
  assert.deepEqual(chunksFor('ShopPage', files, (f) => code[f]), []);
  assert.match(addPreloads('<head></head>', out), /modulepreload.*ProductPage-AbCd1234/);
  assert.equal(addPreloads('<head></head>', []), '<head></head>');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyPreview, isPreviewBot, searchPreview } from './searchPreview.js';
import { onRequestGet } from '../../functions/recherche.js';

const items = [
  { n: 'Brume bath and body works Warm vanilla sugar', r: 'EZ-EZI-0010', b: 'Ezial Boutique', i: 'https://x/brume.jpg' },
  { n: 'Bougie Bath and body work', r: 'EZ-EZI-0085', b: 'Ezial Boutique', i: 'https://x/bougie.jpg' },
  { n: 'Robe élégante', r: 'EZ-SER-0001', b: 'Serus', i: null },
];
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const WA = 'WhatsApp/2.23.20.0';

test('recherche partagée : mot cherché, nombre et photo', () => {
  const p = searchPreview('Bath & body', items);
  assert.equal(p.title, '« Bath & body » sur Ezial');
  assert.match(p.description, /^2 articles/);
  assert.equal(p.image, 'https://x/brume.jpg');
  assert.match(searchPreview('elegante', items).description, /^1 article «/);
  assert.equal(searchPreview('Offre gratuite iphone', items), null);
  assert.equal(searchPreview('', items), null);
});

test("l'aperçu remplace les balises de l'accueil et échappe le texte cherché", () => {
  const out = applyPreview(html, { title: '<script>"x"', description: 'd', image: 'https://x/brume.jpg' }, 'https://ezial.net/recherche?q=a');
  assert.ok(out.includes('<title>&lt;script&gt;&quot;x&quot;</title>'));
  assert.ok(out.includes('property="og:image" content="https://x/brume.jpg"'));
  assert.ok(out.includes('rel="canonical" href="https://ezial.net/recherche?q=a"'));
  assert.ok(!out.includes('ezial-partage.png" />\n    <meta property="og:url"'));
});

const run = (ua, q, assets) => onRequestGet({
  request: new Request(`https://ezial.net/recherche${q}`, { headers: { 'user-agent': ua } }),
  env: { ASSETS: { fetch: assets ?? (async () => Response.json(items)) } },
  next: async () => new Response(html, { headers: { 'content-type': 'text/html' } }),
});

test('visiteuse, recherche vide, aucun résultat ou panne : page normale inchangée', async () => {
  assert.ok(isPreviewBot(WA) && isPreviewBot('facebookexternalhit/1.1') && !isPreviewBot('Mozilla/5.0 (iPhone) Safari'));
  for (const r of [await run('Mozilla/5.0 (iPhone) Safari', '?q=bath'), await run(WA, ''), await run(WA, '?q=zzz'), await run(WA, '?q=bath', async () => { throw new Error('panne'); })]) {
    assert.equal(await r.text(), html);
  }
  assert.match(await (await run(WA, '?q=bath%20and%20body')).text(), /og:title" content="« bath and body » sur Ezial"/);
});

test("bandeau des cookies : proposé sur l'accueil seulement", () => {
  const src = readFileSync(new URL('../components/ConsentBanner.tsx', import.meta.url), 'utf8');
  assert.match(src, /reopened \|\| \(pending && isHomeRoute\(route\)\)/);
});

test('recherche, promos, tendances et collections ne se présentent plus comme la page d’accueil', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  for (const r of ["'/promos'", "'/tendances'", "'/pour-vous'", "'/collection/'", "'/recherche'"]) {
    const line = app.split('\n').find((l) => l.includes(r) && l.includes('Tags('));
    assert.match(line ?? '', /pageTags\(/, r);
  }
});

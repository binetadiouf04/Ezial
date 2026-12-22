// Balise Google Tag Manager : présente sur toutes les pages (index.html sert de modèle au prérendu),
// jamais sur admin / livreur, et autorisée par son empreinte dans la politique de sécurité (_headers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
const ID = 'GTM-NCZ846V8';
const inline = html.match(/<script>(\(function\(w,d,s,l,i\)[\s\S]*?)<\/script>/);

test('le script GTM standard est dans le <head>, avec gtm.start', () => {
  assert.ok(inline, 'script GTM introuvable');
  assert.ok(html.indexOf(inline[0]) < html.indexOf('</head>'));
  assert.ok(inline[1].includes("'gtm.start'") && inline[1].includes(`'${ID}'`));
});
test('non chargé sur admin et livreur', () => {
  assert.ok(inline[1].includes('admin|livreur'));
});
test('noscript dans le <body> avec le même identifiant', () => {
  assert.ok(html.indexOf(`ns.html?id=${ID}`) > html.indexOf('<body'));
});
test("l'empreinte du script est dans la politique de sécurité", () => {
  const hash = createHash('sha256').update(inline[1]).digest('base64');
  assert.ok(headers.includes(`'sha256-${hash}'`), 'empreinte absente de public/_headers');
});

test('GA4 direct (G-4X56TC92EV) : dans le <head>, jamais sur admin / livreur, empreinte autorisée', () => {
  const ga = html.match(/<script>(\(function\(w,d\)\{if[\s\S]*?G-4X56TC92EV[\s\S]*?)<\/script>/);
  assert.ok(ga, 'script GA4 introuvable');
  assert.ok(html.indexOf(ga[0]) < html.indexOf('</head>'));
  assert.ok(ga[1].includes('admin|livreur'));
  const hash = createHash('sha256').update(ga[1]).digest('base64');
  assert.ok(headers.includes(`'sha256-${hash}'`), 'empreinte GA4 absente de public/_headers');
  assert.equal((html.match(/G-4X56TC92EV/g) || []).length, 3, 'identifiant GA4 attendu 3 fois (commentaire exclu : config, src)');
});

test('pixel Meta (1004022122356534) : dans le <head>, jamais sur admin / livreur, empreinte autorisée, noscript', () => {
  const px = html.match(/<script>(\(function\(f,b,e,v,n,t,s\)[\s\S]*?fbevents\.js[\s\S]*?)<\/script>/);
  assert.ok(px, 'script du pixel introuvable');
  assert.ok(html.indexOf(px[0]) < html.indexOf('</head>'));
  assert.ok(px[1].includes('admin|livreur') && px[1].includes("fbq('init','1004022122356534')"));
  const hash = createHash('sha256').update(px[1]).digest('base64');
  assert.ok(headers.includes(`'sha256-${hash}'`), 'empreinte du pixel absente de public/_headers');
  assert.ok(html.indexOf('facebook.com/tr?id=1004022122356534') > html.indexOf('<body'));
});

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
  assert.ok(ga[1].includes("send_page_view:false"), 'pages vues envoyées par le code (adresses nettoyées), pas automatiquement');
  assert.ok(ga[1].includes("ga-disable-G-4X56TC92EV"), 'espace vendeur exclu');
});

test('pixel Meta (1004022122356534) : dans le <head>, jamais sur admin / livreur, empreinte autorisée, noscript', () => {
  const px = html.match(/<script>(\(function\(f,b,e,v,n,t,s\)[\s\S]*?fbevents\.js[\s\S]*?)<\/script>/);
  assert.ok(px, 'script du pixel introuvable');
  assert.ok(html.indexOf(px[0]) < html.indexOf('</head>'));
  assert.ok(px[1].includes('admin|livreur') && px[1].includes("fbq('init','1004022122356534')"));
  // Pixel du compte publicitaire « Ezial » : même code, même consentement, sans configuration automatique.
  assert.ok(px[1].includes("fbq('init','2731843523918680')") && px[1].includes("fbq('set','autoConfig',false,'2731843523918680')"));
  assert.ok(px[1].indexOf("fbq('consent','revoke')") < px[1].indexOf("fbq('init'"), 'consentement avant tout pixel');
  const hash = createHash('sha256').update(px[1]).digest('base64');
  assert.ok(headers.includes(`'sha256-${hash}'`), 'empreinte du pixel absente de public/_headers');
  assert.ok(html.indexOf('facebook.com/tr?id=1004022122356534') > html.indexOf('<body'));
});

test('consentement : refus par défaut, avant Tag Manager et Google Analytics', () => {
  const c = html.match(/<script>(\(function\(w\)\{[\s\S]*?'consent','default'[\s\S]*?)<\/script>/);
  assert.ok(c, 'script de consentement introuvable');
  assert.ok(c[1].includes("analytics_storage:a") && c[1].includes("ad_storage:m") && c[1].includes("denied"));
  assert.ok(html.indexOf(c[0]) < html.indexOf("gtm.start") && html.indexOf(c[0]) < html.indexOf("g('config'"));
  const hash = createHash('sha256').update(c[1]).digest('base64');
  assert.ok(headers.includes(`'sha256-${hash}'`), 'empreinte du script de consentement absente de public/_headers');
});
test('pixel Meta : consentement refusé par défaut, pas de page vue ni de configuration automatique', () => {
  const px = html.match(/<script>(\(function\(f,b,e,v,n,t,s\)[\s\S]*?fbevents\.js[\s\S]*?)<\/script>/);
  assert.ok(px[1].includes("fbq('consent','revoke')") && px[1].includes('disablePushState'));
  assert.ok(px[1].includes("'autoConfig',false") && !px[1].includes("fbq('track'"));
});

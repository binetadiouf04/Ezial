import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectInAppBrowser, externalBrowserUrl, shouldAutoOpenPayment } from './inAppBrowser.ts';

const INSTA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/24B156 Instagram 460.0.0.34.63 (iPhone17,2; iOS 27_2_1; fr_FR)';
const FB = 'Mozilla/5.0 (Linux; Android 16; SM-S9210) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/591.1.0.61.56;IABMV/1;]';

test('navigateurs intégrés reconnus (appareils réels des clientes du 28 et du 29 déc.)', () => {
  assert.deepEqual(detectInAppBrowser(INSTA), { app: 'Instagram', os: 'ios' });
  assert.deepEqual(detectInAppBrowser(FB), { app: 'Facebook', os: 'android' });
  assert.equal(detectInAppBrowser('Mozilla/5.0 (Linux; Android 14) musical_ly_2023 BytedanceWebview/d8a21c6')?.app, 'TikTok');
});

test('Safari, Chrome et ordinateur : rien ne change', () => {
  for (const ua of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.8154.57 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0 Safari/537.36', '',
  ]) assert.equal(detectInAppBrowser(ua), null, ua);
});

test('ouverture dans le vrai navigateur : seulement une adresse d’Ezial, clé conservée', () => {
  const link = 'https://www.ezial.net/suivi/EZI-261229-000104?cle=abc';
  assert.equal(externalBrowserUrl(link, 'ios'), 'x-safari-https://www.ezial.net/suivi/EZI-261229-000104?cle=abc');
  assert.match(externalBrowserUrl(link, 'android'), /^intent:\/\/www\.ezial\.net\/suivi\/EZI-261229-000104\?cle=abc#Intent;scheme=https;/);
  assert.equal(externalBrowserUrl(link, 'autre'), null);
  assert.equal(externalBrowserUrl('https://autre-site.com/', 'ios'), null);
});

test('Snapchat reconnu (appareil réel du 29 déc.)', () => {
  assert.equal(detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Snapchat/14.37.1.0 (like Safari/8624.1.16.10.6)')?.app, 'Snapchat');
});

test('parcours : le paiement se lance directement partout, Safari n’est qu’un secours, et une commande en attente est reprise', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const pay = read('../components/OnlinePayment.tsx');
  assert.match(pay, /<WavePayment \{\.\.\.pay\}/); // jamais remplacé dans Instagram
  assert.match(pay, /<InAppPayHelp/);
  const open = read('../components/guest/OpenInBrowser.tsx');
  assert.doesNotMatch(open, /location\.(assign|href)|useEffect/); // jamais ouvert tout seul
  assert.match(read('../components/guest/TrackOrder.tsx'), /payable && <PayByLink/);
  assert.match(read('../components/WavePayment.tsx'), /<ChangePaymentMethod/);
  assert.match(read('../pages/CheckoutPage.tsx'), /commandes à payer/);
});

test('commande 122 : dans Instagram, la page ne part jamais seule vers Wave (le secours reste visible) ; Safari et Chrome inchangés', () => {
  const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1';
  assert.equal(shouldAutoOpenPayment(true, INSTA), false);
  assert.equal(shouldAutoOpenPayment(true, FB), false);
  assert.equal(shouldAutoOpenPayment(true, safari), true);
  assert.equal(shouldAutoOpenPayment(undefined, safari), false);
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../components/OnlinePayment.tsx'), /shouldAutoOpenPayment\(props\.autoOpen, navigator\.userAgent\)/);
  assert.match(read('../components/WavePayment.tsx'), /Touchez le bouton pour payer/);
});

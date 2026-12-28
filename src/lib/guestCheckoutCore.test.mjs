// Commande sans compte : fonctions pures et règles à ne pas perdre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { anonymousSignInsAllowed, isUsablePhone, normalizeOrderNumber, readTrackingKey, readTrackResult, trackingLink } from './guestCheckoutCore.ts';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const KEY = 'a1'.repeat(32);

test('commande sans compte proposée seulement si Supabase l’autorise', () => {
  assert.equal(anonymousSignInsAllowed({ external: { anonymous_users: true } }), true);
  for (const v of [{ external: { anonymous_users: false } }, {}, null, 'x']) assert.equal(anonymousSignInsAllowed(v), false);
});

test('téléphone : utilisable par le livreur', () => {
  for (const ok of ['+221 77 123 45 67', '771234567', '00221771234567', '+33 6 12 34 56 78']) assert.equal(isUsablePhone(ok), true, ok);
  for (const ko of ['', '+221', '+221 77', '77 12', '+221 77 123']) assert.equal(isUsablePhone(ko), false, ko);
});

test('numéro de commande tapé à la main', () => {
  for (const v of ['EZI-261227-000089', ' ezi 261227 000089 ', '261227-000089', '261227000089']) assert.equal(normalizeOrderNumber(v), 'EZI-261227-000089', v);
  for (const v of ['', '89', 'EZI-', 'bonjour', "EZI-261227-000089'; drop"]) assert.equal(normalizeOrderNumber(v), null, v);
});

test('lien de suivi : clé exacte, jamais envoyée ailleurs que dans le lien', () => {
  const link = trackingLink('EZI-261227-000089', KEY);
  assert.equal(link, `https://www.ezial.net/suivi/EZI-261227-000089?cle=${KEY}`);
  assert.equal(readTrackingKey(`/suivi/EZI-261227-000089?cle=${KEY}`), KEY);
  for (const r of ['/suivi/X', '/suivi/X?cle=abc', `/suivi/X?cle=${KEY}0`]) assert.equal(readTrackingKey(r), null);
});

test('réponse de suivi : introuvable, trop d’essais, commande', () => {
  assert.equal(readTrackResult({ found: false }), 'not_found');
  assert.equal(readTrackResult({ found: false, limited: true }), 'limited');
  assert.equal(readTrackResult(null), 'error');
  const r = readTrackResult({ found: true, full: false, orderNumber: 'EZI-1', total: '8000', shops: [{ name: 'B', type: 'pickup', status: 'ready' }], items: [{ name: 'Robe', quantity: 1, total: 8000 }] });
  assert.equal(typeof r === 'object' && r.order.total, 8000);
  assert.equal(typeof r === 'object' && r.order.deliveryCode, null);
});

test('le suivi par téléphone ne rend jamais les codes (le livreur connaît le numéro et le téléphone)', () => {
  const sql = src('../../docs/sql/commande-sans-compte.sql');
  assert.match(sql, /'pickupCode', case when v_by_key then os\.pickup_code end/);
  assert.match(sql, /if v_by_key and o\.status <> 'cancelled'/);
  assert.match(sql, /ezial_private\.is_guest\(v_uid\) then return 0/); // une session invitée ne reprend jamais les commandes d'une autre
  assert.match(sql, /Créez un compte gratuit pour utiliser un code promo/);
});

test('la clé de suivi n’est jamais envoyée à Google ni à Meta', async () => {
  const { sanitizePath } = await import('./trackingCore.ts');
  assert.equal(sanitizePath(`/suivi/EZI-1?cle=${KEY}`), '/suivi/:id');
});

test('panier, favoris et commandes suivent la création du compte', () => {
  const auth = src('./supabaseCustomerAuth.ts');
  assert.match(auth, /const claim = await prepareGuestClaim\(\)/);
  assert.match(auth, /await claimGuestOrders\(/);
  assert.match(src('../store/AppContext.tsx'), /ezial-saved-v1/);
});

test('le bandeau cookies ne cache jamais les boutons d’achat sur téléphone', () => {
  assert.match(src('../components/ConsentBanner.tsx'), /className="consent-bar /);
  assert.match(src('../pages/CheckoutPage.tsx'), /sticky bottom-\[var\(--consent-bar-h,0px\)\]/, 'le bandeau ne cache pas « Payer »');
  assert.match(src('../index.css'), /html\.has-consent-bar body/);
  assert.match(src('../index.css'), /html\.has-mobile-buy-bar \.consent-bar \{\s*bottom: var\(--mobile-buy-bar-h/);
  assert.match(src('../components/AddedToCartSheet.tsx'), /z-\[65\]/); // panneau du panier au-dessus du bandeau (z-60)
});

test('retour du paiement dans un autre navigateur : « Voir ma commande » change toujours de page', () => {
  const page = src('../components/PaymentReturnStatus.tsx');
  assert.match(page, /navigate\(`\/suivi\//);
  assert.doesNotMatch(page, /navigate\(`\/compte\/commande\//);
  const sql = src('../../docs/sql/commande-sans-compte-2-retour-paiement.sql');
  assert.match(sql, /t\.status = 'confirmed' and o\.payment_status = 'paid'/);
  assert.match(sql, /is_guest\(o\.customer_id\)/); // jamais pour la commande d'un compte
});

// Tests de sécurité des contrôles partagés des fonctions Edge.
// Lancer : npm run test:security
import test from 'node:test';
import assert from 'node:assert/strict';
import { safeEqual, checkSharedSecret, isUuid, safeInternalPath, parsePushPayload, isWithinServiceArea, parseDeliveryFeeRequest, jwtAssuranceLevel, adminMfaSatisfied } from './guards.ts';

const SECRET = 'un-secret-de-test-assez-long-0123456789';
const UID = '11111111-2222-4333-8444-555555555555';

test('secret partagé : refuse tout quand le secret attendu est vide ou trop court', () => {
  assert.equal(checkSharedSecret('', ''), 'unconfigured');
  assert.equal(checkSharedSecret(null, ''), 'unconfigured');
  assert.equal(checkSharedSecret('court', 'court'), 'unconfigured');
});

test('secret partagé : en-tête absent, vide ou différent refusé', () => {
  assert.equal(checkSharedSecret(null, SECRET), 'invalid');
  assert.equal(checkSharedSecret(undefined, SECRET), 'invalid');
  assert.equal(checkSharedSecret('', SECRET), 'invalid');
  assert.equal(checkSharedSecret(SECRET.slice(0, -1), SECRET), 'invalid');
  assert.equal(checkSharedSecret(SECRET + 'x', SECRET), 'invalid');
  assert.equal(checkSharedSecret(SECRET.toUpperCase(), SECRET), 'invalid');
});

test('secret partagé : bon secret accepté', () => {
  assert.equal(checkSharedSecret(SECRET, SECRET), 'ok');
  assert.equal(safeEqual('é€', 'é€'), true);
  assert.equal(safeEqual('a', 'b'), false);
});

test('identifiants : seuls les UUID passent', () => {
  assert.equal(isUuid(UID), true);
  for (const bad of ['', '1', `${UID} or 1=1`, `${UID}\n`, null, 42, {}, ['x']]) assert.equal(isUuid(bad), false);
});

test('notification : adresse de clic toujours interne', () => {
  assert.equal(safeInternalPath('/commande/123'), '/commande/123');
  assert.equal(safeInternalPath('/pro/seller/abonnement?x=1'), '/pro/seller/abonnement?x=1');
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', 'commande', '', null, undefined, 12, '/a\nb', '/' + 'a'.repeat(400)]) {
    assert.equal(safeInternalPath(bad), '/');
  }
});

test('notification : contenu validé et borné', () => {
  assert.deepEqual(parsePushPayload({ userId: UID, title: 'Bonjour', body: 'Texte', url: '/profil' }), { userId: UID, title: 'Bonjour', body: 'Texte', url: '/profil' });
  assert.equal(parsePushPayload({ userId: 'pas-un-uuid', title: 'x' }), null);
  assert.equal(parsePushPayload({ userId: UID, title: '   ' }), null);
  assert.equal(parsePushPayload({ userId: UID, title: 'x', body: { a: 1 } }), null);
  assert.equal(parsePushPayload(null), null);
  assert.equal(parsePushPayload('texte'), null);
  const long = parsePushPayload({ userId: UID, title: 't'.repeat(500), body: 'b'.repeat(5000), url: 'https://evil.example' });
  assert.equal(long.title.length, 120);
  assert.equal(long.body.length, 400);
  assert.equal(long.url, '/');
});

test('frais de livraison : zone de service', () => {
  assert.equal(isWithinServiceArea(14.6937, -17.4441), true); // Dakar
  assert.equal(isWithinServiceArea(14.79, -16.93), true); // Thiès
  assert.equal(isWithinServiceArea(48.85, 2.35), false); // Paris
  assert.equal(isWithinServiceArea(0, 0), false);
  assert.equal(isWithinServiceArea(NaN, -17), false);
  assert.equal(isWithinServiceArea(Infinity, -17), false);
  assert.equal(isWithinServiceArea('14.7', '-17.4'), false);
});

test('frais de livraison : demande validée', () => {
  assert.deepEqual(parseDeliveryFeeRequest({ shopIds: [UID], clientLat: 14.7, clientLng: -17.4 }, 6), { shopIds: [UID], productIds: [], clientLat: 14.7, clientLng: -17.4 });
  assert.deepEqual(parseDeliveryFeeRequest({ shopIds: [UID], productIds: [UID, UID], clientLat: 14.7, clientLng: -17.4 }, 6).productIds, [UID]);
  const bad = [
    { shopIds: [UID], productIds: ['x'], clientLat: 14.7, clientLng: -17.4 },
    { shopIds: [UID], productIds: 'x', clientLat: 14.7, clientLng: -17.4 },
    null, 'x', {},
    { shopIds: [], clientLat: 14.7, clientLng: -17.4 },
    { shopIds: ['abc'], clientLat: 14.7, clientLng: -17.4 },
    { shopIds: [UID, UID], clientLat: 14.7, clientLng: -17.4 },
    { shopIds: Array(7).fill(UID), clientLat: 14.7, clientLng: -17.4 },
    { shopIds: [UID], clientLat: 48.85, clientLng: 2.35 },
    { shopIds: [UID], clientLat: '14.7', clientLng: -17.4 },
    { shopIds: [`${UID},id.neq.x`], clientLat: 14.7, clientLng: -17.4 },
  ];
  for (const input of bad) assert.ok('error' in parseDeliveryFeeRequest(input, 6), JSON.stringify(input));
});

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload) => `Bearer ${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.signature`;

test('double authentification : niveau lu dans le jeton', () => {
  assert.equal(jwtAssuranceLevel(jwt({ sub: UID, aal: 'aal2' })), 'aal2');
  assert.equal(jwtAssuranceLevel(jwt({ sub: UID, aal: 'aal1' })), 'aal1');
  assert.equal(jwtAssuranceLevel(jwt({ sub: UID })), null);
  assert.equal(jwtAssuranceLevel(jwt({ sub: UID, aal: 2 })), null);
  for (const bad of [null, undefined, '', 'Bearer', 'Bearer abc', 'Bearer a.%%%.c', 'aal2']) assert.equal(jwtAssuranceLevel(bad), null);
});

test('double authentification : un administrateur inscrit doit avoir validé son code', () => {
  assert.equal(adminMfaSatisfied('aal1', 0), true);   // aucun facteur : mot de passe seul
  assert.equal(adminMfaSatisfied(null, 0), true);
  assert.equal(adminMfaSatisfied('aal2', 1), true);   // code validé
  assert.equal(adminMfaSatisfied('aal1', 1), false);  // mot de passe seul alors qu'un facteur existe
  assert.equal(adminMfaSatisfied(null, 2), false);
  assert.equal(adminMfaSatisfied('AAL2', 1), false);
});

test('clé VAPID : erreurs de collage courantes nettoyées, longueur vérifiée, jamais de clé dans le diagnostic', async () => {
  const { normalizeVapidKey } = await import('./guards.ts');
  const priv = 'Ab-_0123456789abcdefghijklmnopqrstuvwxyzABC'; // 43 caractères
  assert.equal(priv.length, 43);
  assert.deepEqual(normalizeVapidKey(priv, 'private'), { ok: true, key: priv });
  assert.deepEqual(normalizeVapidKey(`"${priv}="\n`, 'private'), { ok: true, key: priv });
  assert.deepEqual(normalizeVapidKey(` Private Key:\n ${priv} `, 'private'), { ok: true, key: priv });
  assert.deepEqual(normalizeVapidKey('Ab+/0123456789abcdefghijklmnopqrstuvwxyzABC=', 'private'), { ok: true, key: priv });
  assert.deepEqual(normalizeVapidKey(` ${priv}​`, 'private'), { ok: true, key: priv });
  const short = normalizeVapidKey(priv.slice(0, 40), 'private');
  assert.equal(short.ok, false); assert.equal(short.length, 40); assert.ok(!JSON.stringify(short).includes(priv.slice(0, 40)));
  const pub = 'B' + 'A'.repeat(86); // « B... » = octet 0x04
  assert.deepEqual(normalizeVapidKey(pub, 'public'), { ok: true, key: pub });
  assert.equal(normalizeVapidKey(pub, 'private').ok, false); // clé publique collée à la place de la privée
  assert.equal(normalizeVapidKey('', 'private').ok, false);
});

test('campagne : image limitée au stockage Ezial (site-content/push), bouton borné', async () => {
  const { safeCampaignImage, safeActionLabel } = await import('./guards.ts');
  const base = 'https://abc.supabase.co';
  const ok = `${base}/storage/v1/object/public/site-content/push/1700000000-noel.webp`;
  assert.equal(safeCampaignImage(ok, base), ok);
  assert.equal(safeCampaignImage(ok, `${base}/`), ok);
  assert.equal(safeCampaignImage(`${base}/storage/v1/object/public/product-images/x.webp`, base), null);
  assert.equal(safeCampaignImage('https://ailleurs.example/push/x.webp', base), null);
  assert.equal(safeCampaignImage(ok.replace('https', 'http'), base.replace('https', 'http')), null);
  assert.equal(safeCampaignImage(`${ok}" onerror="x`, base), null);
  assert.equal(safeCampaignImage(null, base), null);
  assert.equal(safeActionLabel('  Voir les offres  '), 'Voir les offres');
  assert.equal(safeActionLabel('Un texte de bouton beaucoup trop long pour Android'), 'Un texte de bouton beauc');
  assert.equal(safeActionLabel('\u0007'), null);
  assert.equal(safeActionLabel(42), null);
});

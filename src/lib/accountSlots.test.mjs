import test from 'node:test';
import assert from 'node:assert/strict';
import { connectedAccounts, createAccountStorage, isShopPath, readSlot } from './accountSlots.ts';

const KEY = 'sb-projet-auth-token';
const SHOP = `${KEY}-boutique`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = (user, sid, n = 1) => JSON.stringify({ access_token: `${b64({ alg: 'x' })}.${b64({ session_id: sid, n, é: 'accent' })}.s`, refresh_token: `${sid}-${n}`, user: { id: user } });

function device({ marker = false } = {}) {
  const map = new Map();
  const raw = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
  const d = { map, raw, path: '/', marker };
  d.s = createAccountStorage(raw, { inShopArea: () => isShopPath(d.path), shopOpenHere: () => d.marker });
  d.who = (path) => { d.path = path; return readSlot(d.s.getItem(KEY))?.userId ?? null; };
  return d;
}

test('un seul compte : même clé qu’avant, partagée entre le site et la boutique', () => {
  const d = device();
  d.path = '/pro'; d.s.setItem(KEY, session('boutique', 's1')); d.marker = true;
  assert.deepEqual([...d.map.keys()], [KEY]);
  assert.equal(d.who('/'), 'boutique');
  assert.equal(d.who('/pro/seller'), 'boutique');
  d.path = '/'; d.s.removeItem(KEY);
  assert.equal(d.map.size, 0);
});

test('boutique ouverte puis connexion cliente : les deux restent ouvertes, puis chacune se ferme seule', () => {
  const d = device({ marker: true });
  d.path = '/pro'; d.s.setItem(KEY, session('boutique', 's1'));
  d.path = '/profil'; d.s.setItem(KEY, session('cliente', 's2'));
  assert.equal(d.who('/'), 'cliente');
  assert.equal(d.who('/pro/seller/commandes'), 'boutique');
  const refreshTokens = [...d.map.values()].map((v) => JSON.parse(v).refresh_token);
  assert.equal(new Set(refreshTokens).size, 2, 'session déplacée, jamais copiée');
  d.path = '/profil'; d.s.removeItem(KEY);
  assert.equal(d.who('/'), null);
  assert.equal(d.who('/pro'), 'boutique', 'la boutique reste ouverte');
  // Une autre cliente se connecte : la boutique n'est toujours pas touchée.
  d.path = '/'; d.s.setItem(KEY, session('cliente2', 's3'));
  assert.equal(d.who('/pro'), 'boutique');
});

test('cliente connectée puis ouverture de la boutique : la cliente reste connectée', () => {
  const d = device();
  d.s.setItem(KEY, session('cliente', 's1'));
  d.path = '/pro'; d.s.setItem(KEY, session('boutique', 's2'));
  assert.equal(d.who('/pro'), 'boutique');
  assert.equal(d.who('/'), 'cliente');
  d.path = '/pro'; d.s.removeItem(KEY);
  assert.equal(d.who('/'), 'cliente');
  assert.equal(d.map.has(SHOP), false);
});

test('renouvellement du jeton : chaque session reste à sa place, même si la page a changé entre-temps', () => {
  const d = device({ marker: true });
  d.path = '/pro'; d.s.setItem(KEY, session('boutique', 's1'));
  d.path = '/'; d.s.setItem(KEY, session('cliente', 's2'));
  d.path = '/pro'; d.s.setItem(KEY, session('cliente', 's2', 2)); // réponse arrivée après le changement d'espace
  d.path = '/'; d.s.setItem(KEY, session('boutique', 's1', 2));
  assert.equal(d.who('/'), 'cliente');
  assert.equal(d.who('/pro'), 'boutique');
  assert.equal(JSON.parse(d.map.get(KEY)).refresh_token, 's2-2');
  assert.equal(JSON.parse(d.map.get(SHOP)).refresh_token, 's1-2');
});

test('sans boutique ouverte : une nouvelle cliente remplace l’ancienne, comme avant', () => {
  const d = device();
  d.s.setItem(KEY, session('a', 's1')); d.s.setItem(KEY, session('b', 's2'));
  assert.deepEqual([...d.map.keys()], [KEY]);
  assert.equal(d.who('/'), 'b');
});

test('comptes connectés, autres clés laissées telles quelles, contenu illisible', () => {
  const d = device({ marker: true });
  d.s.setItem('autre', 'x'); assert.equal(d.map.get('autre'), 'x');
  d.path = '/pro'; d.s.setItem(KEY, session('boutique', 's1'));
  assert.deepEqual(connectedAccounts(d.raw, [...d.map.keys()]), { userIds: ['boutique'], separateShop: false });
  d.path = '/'; d.s.setItem(KEY, session('cliente', 's2'));
  assert.deepEqual(connectedAccounts(d.raw, [...d.map.keys()]).userIds.sort(), ['boutique', 'cliente']);
  assert.equal(connectedAccounts(d.raw, [...d.map.keys()]).separateShop, true);
  assert.equal(readSlot('abîmé'), null);
  assert.equal(isShopPath('/produit/pro'), false);
  assert.equal(isShopPath('/pro?vue=connexion'), true);
});

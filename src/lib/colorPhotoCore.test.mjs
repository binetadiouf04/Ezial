import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { variantColor, productPhoto, photoColor, togglePhotoColor, colorsWithoutPhoto } from './colorPhotoCore.ts';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const robe = {
  images: ['blanc.jpg', 'bleu.jpg'], thumbnailUrl: 'blanc-mini.jpg',
  media: [{ url: 'blanc.jpg', type: 'image' }, { url: 'film.mp4', type: 'video' }, { url: 'bleu.jpg', type: 'image', thumbnailUrl: 'bleu-mini.jpg' }],
  colorMediaIndex: { Blanc: 0, 'Bleu ciel': 2, Vert: 1 },
};

test('la couleur choisie donne sa photo, toutes tailles confondues', () => {
  assert.equal(productPhoto(robe, { Taille: 'XL', Couleur: 'Bleu ciel' }), 'bleu-mini.jpg');
  assert.equal(productPhoto(robe, { Taille: 'S', Couleur: 'Blanc' }), 'blanc.jpg');
});

test('sans photo pour la couleur, sans couleur ou avec une vidéo : photo principale', () => {
  assert.equal(productPhoto(robe, { Couleur: 'Rouge' }), 'blanc-mini.jpg');
  assert.equal(productPhoto(robe, {}), 'blanc-mini.jpg');
  assert.equal(productPhoto(robe), 'blanc-mini.jpg');
  assert.equal(productPhoto(robe, { Couleur: 'Vert' }), 'blanc-mini.jpg');
  assert.equal(productPhoto({ images: ['a.jpg'] }, { Couleur: 'Noir' }), 'a.jpg');
  assert.equal(productPhoto(undefined, { Couleur: 'Noir' }), '');
});

test('noms de couleur reconnus, comme en base', () => {
  assert.equal(variantColor({ Taille: 'M', Couleur: 'Noir' }), 'Noir');
  assert.equal(variantColor({ 'Couleur / Teinte': 'Nude' }), 'Nude');
  assert.equal(variantColor({ 'Couleur / Imprimé': 'Léopard' }), 'Léopard');
  assert.equal(variantColor({ Couleur: '', 'Motif / Imprimé': 'Wax' }), 'Wax');
  assert.equal(variantColor({ Taille: 'M' }), undefined);
  assert.equal(variantColor(null), undefined);
  const sql = read('../../docs/sql/photo-par-couleur.sql');
  for (const key of ['Couleur', 'Couleur / Teinte', 'Couleur / Imprimé', 'Motif / Imprimé']) assert.ok(sql.includes(`->>'${key}'`), key);
});

test('vendeuse : un toucher relie, un autre déplace ou retire', () => {
  const photos = [{ key: 'a', kind: 'image' }, { key: 'b', kind: 'image' }, { key: 'v', kind: 'video' }];
  const red = togglePhotoColor(photos, 'a', 'Rouge');
  assert.equal(red[0].color, 'Rouge');
  assert.equal(togglePhotoColor(red, 'a', 'Bleu')[0].color, 'Bleu');
  assert.equal(togglePhotoColor(red, 'a', 'Rouge')[0].color, null);
  assert.equal(togglePhotoColor(photos, 'v', 'Rouge')[2].color, undefined);
  assert.deepEqual(colorsWithoutPhoto(['Rouge', 'Bleu'], red), ['Bleu']);
});

test("une couleur retirée du produit ne reste pas sur la photo", () => {
  assert.equal(photoColor({ color: 'Rouge' }, ['Rouge', 'Bleu']), 'Rouge');
  assert.equal(photoColor({ color: 'Rouge' }, ['Bleu']), null);
  assert.equal(photoColor({}, ['Bleu']), null);
});

test('panier, paiement, suivi et commandes utilisent la photo de la couleur', () => {
  for (const f of ['../components/CartDrawer.tsx', '../pages/ProductPage.tsx', '../components/RateOrderItems.tsx', '../components/guest/TrackOrder.tsx',
    '../pages/CartPage.tsx', '../pages/CheckoutPage.tsx', '../pages/OrderTrackingPage.tsx', '../pages/ProfilePage.tsx']) assert.match(read(f), /productPhoto\(/, f);
  assert.match(read('./supabaseSellerOrders.ts'), /it\.image_url \? resolveImageUrl\(it\.image_url\)/);
  assert.match(read('./supabaseSellerProducts.ts'), /color: input\.images\[i\]\.color \?\? null/);
  assert.match(read('./supabaseSellerProducts.ts'), /color: items\[i\]\.media\.color \?\? null/);
});

test('senteur : chacune montre sa photo, mais une couleur passe toujours avant', () => {
  const huile = { images: ['notes.jpg'], media: [{ url: 'aqua.jpg', type: 'image' }, { url: 'rose.jpg', type: 'image' }], colorMediaIndex: { 'Aqua Quiss': 0, 'Oud Rose': 1 } };
  assert.equal(productPhoto(huile, { Volume: '3 ml', Senteur: 'Oud Rose' }), 'rose.jpg');
  assert.equal(variantColor({ Senteur: 'Vanille', Couleur: 'Noir' }), 'Noir');
  assert.match(read('../../docs/sql/photo-par-senteur.sql'), /p_attributes->>'Senteur'/);
});

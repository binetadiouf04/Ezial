// Brouillon automatique du formulaire produit : jamais de brouillon vide,
// signature stable, mémoire par boutique, rattachement des médias téléversés.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  hasMeaningfulDraftContent, canAutosaveProduct, draftSignature, shouldAutosave, draftStatusLabel,
  draftMemoryKey, readRememberedDraftId, rememberDraftId, forgetDraftId,
  applyAttachedMedia, isUploadStillWanted, blockingProductErrors, DRAFT_AUTOSAVE_DELAY_MS,
} from './productDraftCore.ts';

const empty = { name: '', description: '', price: '', mediaCount: 0 };

test('formulaire ouvert puis quitté : rien à enregistrer (pas de brouillon vide)', () => {
  assert.equal(hasMeaningfulDraftContent(empty), false);
  assert.equal(hasMeaningfulDraftContent({ ...empty, name: '   ', description: '\n ' }), false);
  assert.equal(hasMeaningfulDraftContent({ ...empty, price: '0' }), false);
  assert.equal(hasMeaningfulDraftContent({ ...empty, price: 'abc' }), false);
  // Même avec un état de départ relevé, un formulaire vide n'est jamais enregistré.
  const base = draftSignature({ name: '', media: [] });
  assert.equal(shouldAutosave({ signature: draftSignature({ name: '', media: [], categoryId: 'vetements' }), lastSavedSignature: base, meaningful: false, allowed: true }), false);
});

test('un titre, une description, un prix ou un média suffisent', () => {
  assert.equal(hasMeaningfulDraftContent({ ...empty, name: 'Robe' }), true);
  assert.equal(hasMeaningfulDraftContent({ ...empty, description: 'Coton' }), true);
  assert.equal(hasMeaningfulDraftContent({ ...empty, price: '15000' }), true);
  assert.equal(hasMeaningfulDraftContent({ ...empty, mediaCount: 1 }), true);
});

test('seuls un produit nouveau ou un brouillon sont enregistrés automatiquement', () => {
  assert.equal(canAutosaveProduct(null), true);
  assert.equal(canAutosaveProduct('draft'), true);
  for (const s of ['active', 'disabled', 'flagged']) assert.equal(canAutosaveProduct(s), false, s);
});

test('signature stable : ordre des clés indifférent, valeurs undefined ignorées, ordre des médias significatif', () => {
  assert.equal(draftSignature({ a: 1, b: { y: 2, x: 1 } }), draftSignature({ b: { x: 1, y: 2 }, a: 1 }));
  assert.equal(draftSignature({ a: 1, c: undefined }), draftSignature({ a: 1 }));
  assert.notEqual(draftSignature({ media: ['p1', 'p2'] }), draftSignature({ media: ['p2', 'p1'] }));
});

test('enregistrement : seulement si quelque chose a changé depuis le dernier enregistrement', () => {
  const s1 = draftSignature({ name: 'Robe' });
  const s2 = draftSignature({ name: 'Robe wax' });
  assert.equal(shouldAutosave({ signature: s1, lastSavedSignature: s1, meaningful: true, allowed: true }), false);
  assert.equal(shouldAutosave({ signature: s2, lastSavedSignature: s1, meaningful: true, allowed: true }), true);
  assert.equal(shouldAutosave({ signature: s2, lastSavedSignature: s1, meaningful: true, allowed: false }), false);
  assert.equal(shouldAutosave({ signature: s2, lastSavedSignature: null, meaningful: true, allowed: true }), false);
  assert.ok(DRAFT_AUTOSAVE_DELAY_MS >= 1000 && DRAFT_AUTOSAVE_DELAY_MS <= 2000);
});

test('indicateur : textes courts', () => {
  assert.equal(draftStatusLabel('saved'), 'Brouillon enregistré');
  assert.equal(draftStatusLabel('error'), 'Brouillon non enregistré');
  assert.equal(draftStatusLabel('idle'), '');
  assert.ok(draftStatusLabel('saving').length <= 20);
});

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k), data };
}
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const OTHER = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

test('mémoire : le même brouillon est repris pour la même boutique, jamais pour une autre', () => {
  const st = memoryStorage();
  assert.equal(readRememberedDraftId(st, 'shop-a'), null);
  rememberDraftId(st, 'shop-a', ID);
  assert.equal(readRememberedDraftId(st, 'shop-a'), ID);
  assert.equal(readRememberedDraftId(st, 'shop-b'), null);
  assert.equal(draftMemoryKey('shop-a'), 'ezial:brouillon-produit:shop-a');
});

test('mémoire : oubliée après publication, sauf si un autre brouillon a pris la place', () => {
  const st = memoryStorage();
  rememberDraftId(st, 'shop-a', ID);
  forgetDraftId(st, 'shop-a', OTHER);
  assert.equal(readRememberedDraftId(st, 'shop-a'), ID);
  forgetDraftId(st, 'shop-a', ID);
  assert.equal(readRememberedDraftId(st, 'shop-a'), null);
  rememberDraftId(st, 'shop-a', ID);
  forgetDraftId(st, 'shop-a');
  assert.equal(readRememberedDraftId(st, 'shop-a'), null);
});

test('mémoire : valeur invalide ignorée, stockage absent ou qui lève une erreur toléré', () => {
  const st = memoryStorage();
  st.setItem(draftMemoryKey('shop-a'), 'pas-un-id');
  assert.equal(readRememberedDraftId(st, 'shop-a'), null);
  rememberDraftId(st, 'shop-a', 'pas-un-id');
  assert.equal(st.getItem(draftMemoryKey('shop-a')), 'pas-un-id');
  const throwing = { getItem() { throw new Error('bloqué'); }, setItem() { throw new Error('plein'); }, removeItem() { throw new Error('bloqué'); } };
  assert.equal(readRememberedDraftId(throwing, 'shop-a'), null);
  assert.doesNotThrow(() => rememberDraftId(throwing, 'shop-a', ID));
  assert.doesNotThrow(() => forgetDraftId(throwing, 'shop-a', ID));
  assert.equal(readRememberedDraftId(null, 'shop-a'), null);
  assert.equal(readRememberedDraftId(st, null), null);
});

test('médias : rattachés au brouillon seulement si le fichier n’a pas changé pendant l’envoi', () => {
  const f1 = { name: 'a.jpg' }; const f2 = { name: 'b.jpg' }; const f2bis = { name: 'b-recadre.jpg' };
  const items = [
    { key: 'k1', file: f1, previewUrl: 'blob:1' },
    { key: 'k2', file: f2bis, previewUrl: 'blob:2b' },
    { key: 'k3', existing: { id: 'déjà' }, previewUrl: 'https://x' },
  ];
  const attached = new Map([['k1', { file: f1, existing: { id: 'r1' } }], ['k2', { file: f2, existing: { id: 'r2' } }]]);
  const out = applyAttachedMedia(items, attached);
  assert.deepEqual(out[0].existing, { id: 'r1' });
  assert.equal(out[0].file, undefined);
  assert.equal(out[0].previewUrl, 'blob:1', 'aperçu conservé : pas de rechargement visible');
  assert.equal(out[1].existing, undefined, 'recadré pendant l’envoi : reste à téléverser');
  assert.equal(out[1].file, f2bis);
  assert.equal(out[2], items[2]);
  assert.equal(applyAttachedMedia(items, new Map()), items, 'rien à rattacher : même tableau');
});

test('médias : un média supprimé ou remplacé pendant l’envoi n’est pas gardé en base', () => {
  const f1 = { name: 'a.jpg' };
  assert.equal(isUploadStillWanted([{ key: 'k1', file: f1 }], 'k1', f1), true);
  assert.equal(isUploadStillWanted([], 'k1', f1), false);
  assert.equal(isUploadStillWanted([{ key: 'k1', file: { name: 'autre' } }], 'k1', f1), false);
});

test('brouillon : s’enregistre même incomplet ; « Publier » bloque sur tout ce qui manque', () => {
  const missing = { category: 'x', name: 'x', description: 'x', price: 'x', images: 'x', supplierCost: 'x', promoPrice: 'x', fabricType: 'x' };
  assert.deepEqual(blockingProductErrors(missing, 'draft'), {});
  assert.deepEqual(blockingProductErrors(missing, 'published'), missing);
  assert.deepEqual(blockingProductErrors({ ...missing, gold: 'or' }, 'draft'), { gold: 'or' }, 'or véritable : refusé aussi en brouillon par la base');
});

test('formulaire produit : chaque champ bloquant a un nom en français (jamais « supplierCost » à l’écran)', () => {
  const src = readFileSync(new URL('../pro/pages/seller/SellerProductForm.tsx', import.meta.url), 'utf8');
  const validate = src.slice(src.indexOf('const validate ='), src.indexOf('const buildVariantRows'));
  const labels = src.slice(src.indexOf('const VALIDATION_FIELD_LABELS'), src.indexOf('const makeupColorsByType'));
  const keys = [...new Set([...validate.matchAll(/\be\.(\w+) = /g)].map((m) => m[1]))].filter((k) => k !== 'gold');
  assert.ok(keys.includes('supplierCost') && keys.includes('price') && keys.length >= 9);
  for (const k of keys) assert.ok(new RegExp(`\\b${k}: '`).test(labels), `libellé manquant : ${k}`);
  assert.ok(validate.includes('blockingProductErrors(e, status)'));
});

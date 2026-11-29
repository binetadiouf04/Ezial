import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyMetaSignature, parseMetaInbound, buildTemplatePayload, productsLine } from './metaWhatsApp.ts';

const body = JSON.stringify({ a: 1 });
const sig = 'sha256=' + createHmac('sha256', 'secret').update(body).digest('hex');

test('signature Meta : valide, altérée, absente, secret vide', async () => {
  assert.equal(await verifyMetaSignature(body, sig, 'secret'), true);
  assert.equal(await verifyMetaSignature(body + ' ', sig, 'secret'), false);
  assert.equal(await verifyMetaSignature(body, sig, 'autre'), false);
  assert.equal(await verifyMetaSignature(body, null, 'secret'), false);
  assert.equal(await verifyMetaSignature(body, 'sha256=abc', 'secret'), false);
  assert.equal(await verifyMetaSignature(body, sig, ''), false);
  assert.equal(await verifyMetaSignature(body, sig.replace('sha256=', ''), 'secret'), false);
});

const payload = (messages) => ({ entry: [{ changes: [{ value: { messages } }] }] });

test('messages entrants : texte, bouton, autre type, malformé', () => {
  const m = parseMetaInbound(payload([
    { id: 'w1', from: '221771112233', type: 'text', text: { body: 'Oui dispo demain 10h' } },
    { id: 'w2', from: '221771112233', type: 'button', button: { text: 'Non' } },
    { id: 'w3', from: '221771112233', type: 'audio' },
    { from: '221771112233', type: 'text', text: { body: 'sans id' } },
  ]));
  assert.equal(m.length, 3);
  assert.equal(m[0].from, '+221771112233'); assert.equal(m[0].interpretation.intent, 'available'); assert.equal(m[0].interpretation.confidence, 'high');
  assert.equal(m[1].interpretation.intent, 'unavailable');
  assert.equal(m[2].interpretation.confidence, 'low'); assert.match(m[2].text, /audio/);
  assert.deepEqual(parseMetaInbound(null), []); assert.deepEqual(parseMetaInbound({ entry: 'x' }), []); assert.deepEqual(parseMetaInbound({ entry: [{ changes: [{}] }] }), []);
});

const cfg = { requestTemplate: 'ezial_demande_fournisseur', reminderTemplate: 'ezial_rappel_fournisseur', language: 'fr' };
const items = [{ name: 'Chemise', quantity: 2, options: { taille: 'M', couleur: 'Bleu' }, imagePath: 'p/1.jpg' }, { name: 'Robe', quantity: 1 }];

test('message de demande : référence, produits, photo, aucun prix ni client', () => {
  const p = buildTemplatePayload({ kind: 'request', to: '+221771112233', reference: '1042-F1', items }, cfg, 'https://cdn/x.jpg');
  assert.equal(p.to, '221771112233'); assert.equal(p.template.name, 'ezial_demande_fournisseur');
  assert.equal(p.template.components[0].type, 'header'); assert.equal(p.template.components[0].parameters[0].image.link, 'https://cdn/x.jpg');
  const text = JSON.stringify(p);
  assert.match(text, /1042-F1/); assert.match(text, /2 × Chemise \(M, Bleu\)/); assert.match(text, /1 × Robe/);
  assert.ok(!/prix|price|FCFA|total|client/i.test(text));
  assert.ok(!text.includes('"buttons"'), 'aucun bouton');
});

test('rappel : modèle de rappel, texte seul', () => {
  const p = buildTemplatePayload({ kind: 'reminder', to: '+221771112233', reference: '1042-F1', items }, cfg, 'https://cdn/x.jpg');
  assert.equal(p.template.name, 'ezial_rappel_fournisseur'); assert.equal(p.template.components.length, 1); assert.equal(p.template.components[0].type, 'body');
});

test('demande sans photo : pas d\'en-tête image', () => {
  const p = buildTemplatePayload({ kind: 'request', to: '+221771112233', reference: 'X', items }, cfg, null);
  assert.equal(p.template.components.length, 1);
});

test('nom de produit hostile nettoyé', () => {
  assert.ok(!productsLine([{ name: 'a\nb\tc', quantity: 1 }]).includes('\n'));
});

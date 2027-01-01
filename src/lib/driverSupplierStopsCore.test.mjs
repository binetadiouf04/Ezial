// Tests des arrêts fournisseur de la mission livreur (code pur).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMissionItems, itemsCountLabel, normalizeSupplierStops, supplierStopPlace, canStartDeliveryWithSuppliers, shopsWithoutItems, roadDistanceLabel,
} from './driverSupplierStopsCore.ts';

const raw = [
  { stopId: 'b', order: 2, status: 'en_route', supplierName: 'Grossiste B', address: 'Rue 2', neighborhood: 'Médina', latitude: '14.68', longitude: -17.44, phone: '+221770000002', slotText: '10h', items: [{ name: 'Robe', quantity: 2, options: { taille: 'M', couleur: 'Rouge' }, imagePath: 'a/b.webp' }], price: 9999, amountDue: 5000 },
  { stopId: 'a', order: 1, status: 'pending', supplierName: 'Grossiste A', zone: 'Dakar', items: [] },
  { stopId: 'c', order: 3, status: 'bizarre', items: [{ name: 'X', quantity: 0 }] },
  null,
  { order: 4 },
];

test('arrêts triés par ordre, lignes invalides ignorées', () => {
  const s = normalizeSupplierStops(raw);
  assert.deepEqual(s.map((x) => x.stopId), ['a', 'b', 'c']);
  assert.equal(s[2].status, 'pending');
  assert.equal(s[2].items[0].quantity, 1);
  assert.deepEqual(normalizeSupplierStops(null), []);
});

test('variantes, coordonnées et aucun champ financier', () => {
  const s = normalizeSupplierStops(raw);
  const b = s[1];
  assert.equal(b.items[0].options, 'M · Rouge');
  assert.equal(b.latitude, 14.68);
  assert.equal(s[0].latitude, null);
  assert.ok(!('price' in b) && !('amountDue' in b));
  assert.ok(!JSON.stringify(b).includes('9999'));
});

test('quartier et adresse sur une ligne', () => {
  assert.equal(supplierStopPlace({ neighborhood: 'Médina', zone: 'Dakar', address: 'Rue 2' }), 'Médina · Rue 2');
});

test('départ en livraison : débloqué sans arrêt, bloqué tant qu\'un arrêt n\'est pas collecté', () => {
  assert.equal(canStartDeliveryWithSuppliers([]), true);
  assert.equal(canStartDeliveryWithSuppliers([{ status: 'picked_up' }, { status: 'en_route' }]), false);
  assert.equal(canStartDeliveryWithSuppliers([{ status: 'pending' }]), false);
  assert.equal(canStartDeliveryWithSuppliers([{ status: 'picked_up' }, { status: 'picked_up' }]), true);
});

test("article seulement chez le fournisseur : pas de passage en boutique (commande 87, 28 déc. 2026)", async () => {
  const { shopsServedBySuppliers } = await import('./driverSupplierStopsCore.ts');
  const four = { kind: 'pickup', shopIds: [] };
  const client = { kind: 'client', shopIds: [] };
  assert.deepEqual(shopsServedBySuppliers(['a'], [four, client], 1), ['a']);
  assert.deepEqual(shopsServedBySuppliers(['a', 'b'], [four, { kind: 'pickup', shopIds: ['b'] }, client], 1), ['a'], 'la boutique en stock reste à visiter');
  assert.deepEqual(shopsServedBySuppliers(['a'], [four, client], 0), [], 'sans arrêt fournisseur : écran habituel');
  assert.deepEqual(shopsServedBySuppliers(['a'], null, 1), [], 'sans itinéraire : écran habituel');
});

test('articles par point de collecte : tailles et couleurs visibles, aucun prix', () => {
  const m = normalizeMissionItems([
    { pointId: 'momo', items: [{ name: 'Débardeur', quantity: 2, options: { Taille: 'M', Couleur: 'Noir' }, imagePath: 'a.jpg', unit_cost: 2500 }] },
    { pointId: 'ezial', items: [{ name: 'Baya', quantity: 1, options: {}, waistCm: 82.5, imagePath: null }] },
    null, { items: [] },
  ]);
  assert.deepEqual([...m.keys()], ['momo', 'ezial']);
  assert.deepEqual(m.get('momo'), [{ name: 'Débardeur', quantity: 2, options: 'M · Noir', imagePath: 'a.jpg' }]);
  assert.equal(m.get('ezial')[0].options, 'Tour de taille 82,5 cm');
  assert.equal(itemsCountLabel([...m.values()].flat()), '3 articles');
  assert.equal(itemsCountLabel([{ quantity: 1 }]), '1 article');
  assert.equal(normalizeMissionItems(null).size, 0);
});

test('commande 125 : un seul arrêt chez le fournisseur sans position, jamais la boutique vide', () => {
  const items = new Map([['fournisseur', [{ name: 'Bralettes' }]]]);
  assert.deepEqual(shopsWithoutItems(['ezial'], items, 1), ['ezial']);
  assert.deepEqual(shopsWithoutItems(['ezial'], new Map([...items, ['ezial', [{}]]]), 1), [], 'article aussi chez Ezial : deux arrêts');
  assert.deepEqual(shopsWithoutItems(['ezial'], new Map(), 1), [], 'articles non chargés : on ne suppose rien');
  assert.deepEqual(shopsWithoutItems(['ezial'], items, 0), [], 'aucun fournisseur : écran habituel');
});

test('écran livreur sans répétition : une carte par arrêt, un seul bouton', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const page = read('../pro/pages/driver/DriverMissionDetail.tsx');
  assert.doesNotMatch(page, /<MissionRoute\s|Fournisseurs à collecter|Prochain arrêt/);
  assert.match(page, /<CollectCard/);
  const card = read('../pro/pages/driver/CollectCard.tsx');
  assert.equal(card.match(/btn-primary/g).length, 1);
  assert.match(card, /Colis récupéré/);
  // Boutique et fournisseur : Itinéraire et Appeler toujours présents (30 déc. 2026).
  assert.match(page, /phone=\{shopPhones\[c\.shopId\]\}/);
  assert.match(page, /phone=\{s\.phone\}/);
  assert.equal(page.match(/onNavigate=\{collectNav\(/g).length, 2);
  assert.doesNotMatch(card, /FCFA|prix fournisseur/i);
});

test('distance affichée au livreur : par la route, jamais à vol d’oiseau ni inventée', async () => {
  assert.equal(roadDistanceLabel(4300), '4,3 km par la route, de la première collecte à l’arrivée');
  assert.match(roadDistanceLabel(30), /^0,1 km/);
  for (const v of [null, undefined, 0, -5, Number.NaN]) assert.equal(roadDistanceLabel(v), null);
  const { readFile } = await import('node:fs/promises');
  for (const f of ['../pro/pages/driver/DriverMissionDetail.tsx', '../utils/geo.ts']) {
    assert.doesNotMatch(await readFile(new URL(f, import.meta.url), 'utf8'), /haversine/i);
  }
});

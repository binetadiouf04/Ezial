// Tests des arrêts fournisseur de la mission livreur (code pur).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMissionItems, itemsCountLabel,normalizeSupplierStops, supplierStopStatusLabel, supplierStopActionLabel, supplierStopPlace,
  canStartDeliveryWithSuppliers, supplierStopsProgress, SUPPLIERS_FIRST_MESSAGE,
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

test('libellés de statut et d\'action', () => {
  assert.equal(supplierStopStatusLabel('pending'), 'À collecter');
  assert.equal(supplierStopStatusLabel('en_route'), 'En route vers le fournisseur');
  assert.equal(supplierStopStatusLabel('picked_up'), 'Collecté');
  assert.equal(supplierStopActionLabel('pending'), 'En route vers le fournisseur');
  assert.equal(supplierStopActionLabel('en_route'), 'Marchandise collectée');
  assert.equal(supplierStopActionLabel('picked_up'), null);
  assert.equal(supplierStopPlace({ neighborhood: 'Médina', zone: 'Dakar', address: 'Rue 2' }), 'Médina · Rue 2');
});

test('départ en livraison : débloqué sans arrêt, bloqué tant qu\'un arrêt n\'est pas collecté', () => {
  assert.equal(canStartDeliveryWithSuppliers([]), true);
  assert.equal(canStartDeliveryWithSuppliers([{ status: 'picked_up' }, { status: 'en_route' }]), false);
  assert.equal(canStartDeliveryWithSuppliers([{ status: 'pending' }]), false);
  assert.equal(canStartDeliveryWithSuppliers([{ status: 'picked_up' }, { status: 'picked_up' }]), true);
  assert.deepEqual(supplierStopsProgress([{ status: 'picked_up' }, { status: 'pending' }]), { collected: 1, total: 2 });
  assert.equal(SUPPLIERS_FIRST_MESSAGE, 'Collectez d\'abord tous les fournisseurs.');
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

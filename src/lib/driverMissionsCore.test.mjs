// Tests des missions Ezial Livreur (code pur) : le téléphone du client
// n'apparaît jamais tant que la mission n'est pas attribuée.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isHqDelivery, HQ_DESTINATION, buildDriverMission, buildAvailableMissionFromRpc, isMissionCancelled, missionPickupPoints, pickupPointsFromRoute, ANONYMOUS_CUSTOMER_NAME } from './driverMissionsCore.ts';

const destination = {
  order_number: 'EZ-1',
  neighborhood: 'Mermoz',
  delivery_address: 'Villa 12',
  delivery_latitude: '14.7',
  delivery_longitude: '-17.47',
  preferred_delivery_slot: '10h-12h',
  preferred_delivery_date: '2026-11-26',
};
const customer = { first_name: 'Awa', last_name: 'Test', phone: '+221771111111' };
const stop = {
  stop_id: 's1', shop_id: 'b1', stop_order: 1, status: 'pending', picked_up_at: null,
  shop_name: 'Boutique Test', shop_neighborhood: 'Plateau', shop_address: 'Rue 1', shop_latitude: 14.67, shop_longitude: -17.43,
};

test('mission disponible : adresse visible, téléphone et nom jamais repris', () => {
  const m = buildDriverMission({
    row: { id: 'm1', order_id: 'o1', driver_id: null, status: 'available', created_at: '2026-11-25T08:00:00Z' },
    destination,
    customer, // même si la donnée arrivait par erreur
    stops: [stop],
    urgent: true,
  });
  assert.equal(m.customerPhone, '');
  assert.equal(m.customerName, ANONYMOUS_CUSTOMER_NAME);
  assert.equal(m.destination, 'Mermoz');
  assert.equal(m.destinationAddress, 'Villa 12');
  assert.equal(m.destinationLatitude, 14.7);
  assert.equal(m.destinationLongitude, -17.47);
  assert.equal(m.urgent, true);
  assert.equal(m.collections[0].shopName, 'Boutique Test');
  assert.doesNotMatch(JSON.stringify(m), /\+2217|Awa/);
});

test('mission attribuée : téléphone et nom visibles pour livrer', () => {
  const m = buildDriverMission({
    row: { id: 'm2', order_id: 'o2', driver_id: 'd1', status: 'out_for_delivery', created_at: '2026-11-25T08:00:00Z' },
    destination,
    customer,
    stops: [{ ...stop, status: 'picked_up', picked_up_at: '2026-11-25T09:00:00Z' }],
    urgent: false,
  });
  assert.equal(m.customerPhone, '+221771111111');
  assert.equal(m.customerName, 'Awa Test');
  assert.equal(m.step, 'to_customer');
  assert.equal(m.collections[0].collected, true);
});

test('ligne de driver_available_missions() : jamais de coordonnées du client', () => {
  const m = buildAvailableMissionFromRpc({
    mission_id: 'm1', order_id: 'o1', created_at: '2026-11-25T08:00:00Z', is_urgent: null,
    ...destination,
    // Champs qui ne devraient jamais être là : ignorés quand même.
    phone: '+221771111111', first_name: 'Awa', gift_recipient_phone: '+221772222222',
    stops: [stop],
  });
  assert.equal(m.customerPhone, '');
  assert.equal(m.customerName, ANONYMOUS_CUSTOMER_NAME);
  assert.equal(m.driverId, undefined);
  assert.equal(m.urgent, false);
  assert.equal(m.orderId, 'EZ-1');
  assert.equal(m.step, 'to_collection');
  assert.doesNotMatch(JSON.stringify(m), /\+2217|Awa/);
});

test('arrêts triés dans l’ordre de collecte, liste vide tolérée', () => {
  const m = buildAvailableMissionFromRpc({
    mission_id: 'm1', order_id: 'o1', created_at: '2026-11-25T08:00:00Z', is_urgent: false, ...destination,
    stops: [{ ...stop, stop_id: 's2', stop_order: 2 }, stop],
  });
  assert.deepEqual(m.collections.map((c) => c.stopId), ['s1', 's2']);
  const vide = buildAvailableMissionFromRpc({ mission_id: 'm3', order_id: 'o3', created_at: 'x', is_urgent: false, ...destination, stops: null });
  assert.deepEqual(vide.collections, []);
  assert.equal(vide.step, 'to_collection');
});

test('mission annulée (boutique qui ne peut pas honorer sa commande) : repérée pour disparaître de la liste du livreur', () => {
  assert.equal(isMissionCancelled({ status: 'cancelled' }), true);
  for (const status of ['available', 'accepted', 'picking_up', 'out_for_delivery', 'delivered']) assert.equal(isMissionCancelled({ status }), false);
});

test('point de repère du client : visible dès que la mission est attribuée, jamais avant', () => {
  const avecRepere = { ...customer, delivery_notes: ' Point de repère : près de la mosquée verte ' };
  const base = { id: 'm4', order_id: 'o4', created_at: '2026-12-28T08:00:00Z' };
  const attribuee = buildDriverMission({ row: { ...base, driver_id: 'd1', status: 'assigned' }, destination, customer: avecRepere, stops: [stop], urgent: false });
  assert.equal(attribuee.destinationNotes, 'Point de repère : près de la mosquée verte');
  const libre = buildDriverMission({ row: { ...base, driver_id: null, status: 'available' }, destination, customer: avecRepere, stops: [stop], urgent: false });
  assert.equal(libre.destinationNotes, undefined);
  const vide = buildDriverMission({ row: { ...base, driver_id: 'd1', status: 'assigned' }, destination, customer: { ...customer, delivery_notes: '  ' }, stops: [stop], urgent: false });
  assert.equal(vide.destinationNotes, undefined);
});

test('livraison validée par le code seul : plus de photo demandée ni relue par l’application livreur', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const page = read('../pro/pages/driver/DriverMissionDetail.tsx');
  assert.doesNotMatch(page, /type="file"|Photo du colis/);
  assert.match(page, /disabled=\{\(!mission\.toHq && deliveryCode\.length !== 4\)/); // sauf dépôt GP au siège (31 déc. 2026)
  // Les liens de photos de preuve figeaient la base et l’ouverture de l’application (28 déc. 2026).
  assert.doesNotMatch(read('./supabaseDriverMissions.ts'), /resolveSecurePhotoUrl|createSignedUrl|proof_photo_path/);
  const sql = read('../../docs/sql/photos-securisees-lecture-rapide.sql');
  assert.match(sql, /using \(bucket_id = 'secure-photos' and public\.rls_can_read_secure_photo\(name\)\)/);
});

test('sans compte : lien à copier, compte tout en bas, retour seulement après réception', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.doesNotMatch(read('../components/guest/SaveTrackingLink.tsx'), /whatsapp/i);
  const detail = read('../pages/OrderDetailPage.tsx');
  assert.ok(detail.indexOf('<GuestOrderLinks') > detail.indexOf('<InvoiceCard'));
  // Même interface avec ou sans compte : aucun formulaire de compte sur la page de commande, tous les onglets dans « Mon compte ».
  assert.doesNotMatch(read('../components/guest/GuestOrderCard.tsx'), /GuestAccountForm/);
  const profile = read('../pages/ProfilePage.tsx');
  assert.doesNotMatch(profile, /Vous commandez sans compte/);
  for (const p of ['../components/guest/GuestOrderCard.tsx', '../pages/ProfilePage.tsx']) assert.match(read(p), /<CreateAccountRow /);
  assert.match(read('../components/guest/CreateAccountRow.tsx'), /GUEST_ACCOUNT_BENEFIT/);
  assert.match(profile, /\{ id: 'info', label: 'Mes informations'/);
  assert.match(detail, /\{received && \(\s*<button onClick=\{\(\) => setClaimModal\('retour_echange'\)/);
});

test('points de collecte : le fournisseur est affiché, pas « Ezial Boutique »', () => {
  const collections = [{ shopName: 'Ezial Boutique', collected: false }];
  const pickupPoints = pickupPointsFromRoute([
    { kind: 'pickup', names: ['Dame Golden'], done: true }, { kind: 'pickup', names: ['Momo'], done: false }, { kind: 'client', names: [], done: false },
  ]);
  assert.deepEqual(missionPickupPoints({ collections, pickupPoints }), [{ name: 'Dame Golden', done: true }, { name: 'Momo', done: false }]);
  // Sans itinéraire (ancienne commande) : la boutique, comme avant.
  assert.equal(pickupPointsFromRoute(null), undefined);
  assert.deepEqual(missionPickupPoints({ collections }), [{ name: 'Ezial Boutique', done: false }]);
});

test('commande internationale : le livreur dépose au siège, sans téléphone ni ville à l’étranger', () => {
  const gp = { ...destination, neighborhood: null, delivery_address: 'Retrait GP — adresse communiquée à l\'arrivée, Casablanca (Maroc)', delivery_latitude: null, delivery_longitude: null };
  const m = buildDriverMission({ row: { id: 'm9', order_id: 'o9', driver_id: 'd1', status: 'accepted', created_at: '2026-12-31T13:00:00Z' }, destination: gp, customer: { ...customer, delivery_notes: 'x' }, stops: [stop], urgent: false });
  assert.equal(m.toHq, true);
  assert.equal(m.destination, HQ_DESTINATION.name);
  assert.equal(m.destinationLatitude, HQ_DESTINATION.latitude);
  assert.equal(m.customerPhone, '');
  assert.equal(m.destinationNotes, undefined);
  assert.match(m.customerName, /^Awa/); // le prénom aide à reconnaître le sac
  assert.doesNotMatch(JSON.stringify(m), /Casablanca|\+2217/);
  assert.equal(isHqDelivery('Envoi La Poste depuis Paris — Lyon (France)'), true);
  assert.equal(isHqDelivery('Villa 12'), false);
  assert.equal(buildDriverMission({ row: { id: 'm8', order_id: 'o8', driver_id: 'd1', status: 'accepted', created_at: '2026-12-31T13:00:00Z' }, destination, customer, stops: [stop], urgent: false }).customerPhone, '+221771111111');
});

test('dépôt GP au siège : aucun code demandé, code toujours demandé pour une cliente', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../pro/pages/driver/DriverMissionDetail.tsx', import.meta.url), 'utf8');
  assert.match(page, /\{!mission\.toHq && <div>\s*<label htmlFor="delivery-code"/);
  assert.match(page, /disabled=\{\(!mission\.toHq && deliveryCode\.length !== 4\) \|\| busy !== null\}/);
  const sql = readFileSync(new URL('../../docs/sql/gp-depot-sans-code.sql', import.meta.url), 'utf8');
  assert.match(sql, /is_gp_order\(m\.order_id\)/);
  assert.match(sql, /s\.status <> 'picked_up'/);
});

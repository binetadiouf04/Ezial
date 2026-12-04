// Tests de l'onglet « International » d'Ezial Admin (code pur).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatXof, formatSignedXof, formatGrams, formatPercent, marginTone, parseDecimalInput, parseNumberField, parseGramsInput,
  parseWeightList, parseTierRows, parseTierText, parsePackagingRows, buildBatchPaymentPatch, batchPaymentForm, numToField,
  INTL_ORDER_FILTERS, matchesIntlFilter, filterIntlOrders, countIntlOrders, destinationOptions, summarizeSelection,
  checkBatchSelection, checkStatusChange, nextWeightTargetId, weightGap, shopStatusLabel, nextBatchStatus, labelQrPayload,
  cityState, missingFxCurrencies, fxAgeDays, lastDaysRange, dateInputToIso, sortGroupsByRevenue, compareScenarios,
} from './adminInternationalCore.ts';

const order = (over = {}) => ({
  orderId: 'o1', orderNumber: 'EZ-1001', parcelCode: 'EZ-AB12CD34', status: 'collecting', incident: null, batchId: null,
  countryCode: 'FR', country: 'France', cityId: 'paris', city: 'Paris', partnerId: 'gp1', paid: true, readyToShip: true,
  weightGrams: null, estimatedWeightG: 800, ...over,
});
const partners = [
  { id: 'gp1', name: 'GP Paris', allowsMultiDestination: false },
  { id: 'gp2', name: 'GP France', allowsMultiDestination: true },
];

test('formats : FCFA, signe, grammes, pourcentage', () => {
  assert.equal(formatXof(9839), '9 839 FCFA');
  assert.equal(formatXof(0), '0 FCFA');
  assert.equal(formatSignedXof(-1500), '−1 500 FCFA');
  assert.equal(formatSignedXof(250), '+250 FCFA');
  assert.equal(formatGrams(850), '850 g');
  assert.equal(formatGrams(1250), '1,25 kg');
  assert.equal(formatGrams(null), '—');
  assert.equal(formatPercent(12.34), '12,3 %');
  assert.equal(formatPercent(null), '—');
});

test('marge négative en rouge, nulle ou inconnue neutre', () => {
  assert.equal(marginTone(-1), 'negative');
  assert.equal(marginTone(500), 'positive');
  assert.equal(marginTone(0), 'neutral');
  assert.equal(marginTone(null), 'neutral');
});

test('saisie des nombres à la française', () => {
  assert.equal(parseDecimalInput('12,5'), 12.5);
  assert.equal(parseDecimalInput('1 500'), 1500);
  assert.equal(parseDecimalInput(''), null);
  assert.ok(Number.isNaN(parseDecimalInput('douze')));
  assert.deepEqual(parseNumberField('', { label: 'Tarif' }), { ok: true, value: null });
  assert.equal(parseNumberField('', { label: 'Tarif', required: true }).ok, false);
  assert.equal(parseNumberField('-1', { label: 'Tarif', min: 0 }).ok, false);
  assert.equal(parseNumberField('2,5', { label: 'Coût', integer: true }).ok, false);
  assert.deepEqual(parseNumberField('1500', { label: 'Coût', integer: true, min: 0 }), { ok: true, value: 1500 });
});

test('poids réel : grammes, kilogrammes explicites, effacement, limites', () => {
  assert.deepEqual(parseGramsInput('850'), { ok: true, value: 850 });
  assert.deepEqual(parseGramsInput('1 250'), { ok: true, value: 1250 });
  assert.deepEqual(parseGramsInput('1,25 kg'), { ok: true, value: 1250 });
  assert.deepEqual(parseGramsInput('900g'), { ok: true, value: 900 });
  assert.deepEqual(parseGramsInput(''), { ok: true, value: null });
  assert.equal(parseGramsInput('0').ok, false);
  assert.equal(parseGramsInput('100001').ok, false);
  assert.equal(parseGramsInput('abc').ok, false);
  assert.equal(parseGramsInput('8,5').ok, false); // une virgule sans « kg » est ambiguë : refusée
});

test('liste de poids du simulateur', () => {
  assert.deepEqual(parseWeightList('500, 800 1200;300'), { ok: true, value: [500, 800, 1200, 300] });
  assert.deepEqual(parseWeightList('  '), { ok: true, value: [] });
  assert.equal(parseWeightList('500, 1,2').ok, true); // « 1 » et « 2 » : grammes entiers
  assert.equal(parseWeightList('500, x').ok, false);
  assert.equal(parseWeightList('0').ok, false);
});

test('paliers : tri, lignes vides ignorées, doublons refusés', () => {
  assert.deepEqual(parseTierRows([{ fromKg: '10', ratePerKg: '9' }, { fromKg: '', ratePerKg: '' }, { fromKg: '0', ratePerKg: '12' }]),
    { ok: true, value: [{ fromKg: 0, ratePerKg: 12 }, { fromKg: 10, ratePerKg: 9 }] });
  assert.equal(parseTierRows([{ fromKg: '0', ratePerKg: '12' }, { fromKg: '0', ratePerKg: '11' }]).ok, false);
  assert.equal(parseTierRows([{ fromKg: '5', ratePerKg: '' }]).ok, false);
  assert.deepEqual(parseTierText('0:12 ; 10:10,5'), { ok: true, value: [{ fromKg: 0, ratePerKg: 12 }, { fromKg: 10, ratePerKg: 10.5 }] });
});

test('formats d’emballage : nom obligatoire, du plus petit au « sans limite »', () => {
  const r = parsePackagingRows([
    { name: 'Grand sac', weightG: '120', maxContentG: '' },
    { name: 'Petit sac', weightG: '40', maxContentG: '1000' },
    { name: '', weightG: '', maxContentG: '' },
  ]);
  assert.deepEqual(r, { ok: true, value: [{ name: 'Petit sac', weightG: 40, maxContentG: 1000 }, { name: 'Grand sac', weightG: 120, maxContentG: null }] });
  assert.equal(parsePackagingRows([{ name: '', weightG: '50', maxContentG: '' }]).ok, false);
  assert.equal(parsePackagingRows([]).ok, false);
});

test('paiement au GP : champs envoyés, vides = effacer, contrôles', () => {
  const form = { paidAmount: '152,40', paidCurrency: 'eur', paymentMethod: ' Wave ', paymentReference: 'R1', receiptUrl: 'https://exemple.sn/recu.pdf',
    departureDate: '2026-12-03', carrierReference: '', extraFeesXof: '2 000', notes: '' };
  const r = buildBatchPaymentPatch(form);
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { paidAmount: 152.4, paidCurrency: 'EUR', paymentMethod: 'Wave', paymentReference: 'R1', receiptUrl: 'https://exemple.sn/recu.pdf',
    departureDate: '2026-12-03', carrierReference: '', extraFeesXof: 2000, notes: '' });
  assert.equal(buildBatchPaymentPatch({ ...form, paidAmount: '' }).value.paidAmount, '');
  assert.equal(buildBatchPaymentPatch({ ...form, receiptUrl: 'javascript:alert(1)' }).ok, false);
  assert.equal(buildBatchPaymentPatch({ ...form, paidCurrency: 'EURO' }).ok, false);
  assert.equal(buildBatchPaymentPatch({ ...form, extraFeesXof: '10,5' }).ok, false);
  assert.equal(buildBatchPaymentPatch({ ...form, departureDate: '03/12/2026' }).ok, false);
  const back = batchPaymentForm({ paidAmount: 152.4, paidCurrency: null, paymentMethod: null, paymentReference: null, receiptUrl: null,
    departureDate: '2026-12-03', carrierReference: null, extraFeesXof: 2000, notes: null }, 'EUR');
  assert.equal(back.paidAmount, '152,4');
  assert.equal(back.paidCurrency, 'EUR');
  assert.equal(numToField(null), '');
});

test('filtres des commandes : à grouper, groupage, transit, disponibles, incidents', () => {
  const list = [
    order({ orderId: 'a' }),
    order({ orderId: 'b', batchId: 'L1' }),
    order({ orderId: 'c', batchId: 'L1', status: 'in_transit' }),
    order({ orderId: 'd', batchId: 'L1', status: 'handed_over', incident: 'delayed' }),
    order({ orderId: 'e', batchId: 'L2', status: 'available', countryCode: 'CA', country: 'Canada', cityId: 'mtl', city: 'Montréal' }),
  ];
  const ids = (f, d = { country: '', cityId: '' }) => filterIntlOrders(list, f, d).map((o) => o.orderId);
  assert.deepEqual(ids('to_group'), ['a']);
  assert.deepEqual(ids('in_batch'), ['b']);
  assert.deepEqual(ids('in_transit'), ['c', 'd']);
  assert.deepEqual(ids('available'), ['e']);
  assert.deepEqual(ids('incidents'), ['d']);
  assert.deepEqual(ids('all', { country: 'CA', cityId: '' }), ['e']);
  assert.deepEqual(ids('all', { country: '', cityId: 'paris' }), ['a', 'b', 'c', 'd']);
  const counts = countIntlOrders(list, { country: 'FR', cityId: '' });
  assert.deepEqual(counts, { to_group: 1, in_batch: 1, in_transit: 2, available: 0, incidents: 1, all: 4 });
  assert.equal(INTL_ORDER_FILTERS.length, 6);
  assert.equal(matchesIntlFilter(order({ status: 'picked_up' }), 'to_group'), false);
  const opts = destinationOptions(list);
  assert.deepEqual(opts.map((c) => c.code), ['CA', 'FR']);
  assert.deepEqual(opts[1].cities, [{ id: 'paris', name: 'Paris' }]);
});

test('groupage : un seul pays, un seul partenaire, plusieurs villes si accepté, commandes prêtes', () => {
  assert.equal(checkBatchSelection([], partners).ok, false);
  const ok = checkBatchSelection([order({ orderId: 'a' }), order({ orderId: 'b' })], partners);
  assert.deepEqual(ok, { ok: true, value: { partnerId: 'gp1', countryCode: 'FR', cityIds: ['paris'] } });
  assert.match(checkBatchSelection([order(), order({ orderId: 'b', countryCode: 'CA' })], partners).error, /seul pays/);
  assert.match(checkBatchSelection([order(), order({ orderId: 'b', partnerId: 'gp2' })], partners).error, /seul partenaire/);
  assert.match(checkBatchSelection([order(), order({ orderId: 'b', cityId: 'lyon', city: 'Lyon' })], partners).error, /plusieurs villes/);
  assert.equal(checkBatchSelection([order({ partnerId: 'gp2' }), order({ orderId: 'b', partnerId: 'gp2', cityId: 'lyon' })], partners).ok, true);
  assert.match(checkBatchSelection([order({ readyToShip: false })], partners).error, /pas encore prêtes : EZ-1001/);
  assert.match(checkBatchSelection([order({ paid: false })], partners).error, /non payées/);
  assert.match(checkBatchSelection([order({ batchId: 'L1' })], partners).error, /Déjà dans un groupage/);
  assert.match(checkBatchSelection([order({ status: 'handed_over' })], partners).error, /Déjà expédiées/);
  assert.match(checkBatchSelection([order({ partnerId: null })], partners).error, /Aucun partenaire GP/);
});

test('changement de statut groupé et résumé de la sélection', () => {
  assert.equal(checkStatusChange([order()], 'handed_over').ok, true);
  assert.match(checkStatusChange([order({ readyToShip: false })], 'in_transit').error, /pas prêtes/);
  assert.equal(checkStatusChange([order({ readyToShip: false })], 'collecting').ok, true);
  assert.match(checkStatusChange([order({ paid: false })], 'collecting').error, /non payées/);
  assert.equal(checkStatusChange([order()], 'livree').ok, false);
  assert.equal(checkStatusChange([], 'available').ok, false);
  const s = summarizeSelection([order({ weightGrams: 900 }), order({ orderId: 'b', estimatedWeightG: 500 })]);
  assert.deepEqual(s, { count: 2, estimatedG: 1300, realG: 900, missingWeights: 1, budgetG: 1400 });
});

test('saisie rapide : passage à la prochaine commande sans poids réel', () => {
  const list = [order({ orderId: 'a' }), order({ orderId: 'b', weightGrams: 700 }), order({ orderId: 'c' })];
  assert.equal(nextWeightTargetId(list, 'a'), 'c');
  assert.equal(nextWeightTargetId(list, 'c'), null);
  assert.equal(weightGap({ weightGrams: 900, estimatedWeightG: 800 }), 100);
  assert.equal(weightGap({ weightGrams: null, estimatedWeightG: 800 }), null);
  assert.equal(shopStatusLabel('ready'), 'Prête');
  assert.equal(shopStatusLabel('inconnu'), 'inconnu');
});

test('groupages : étape suivante ; étiquette : QR code du colis et de la commande', () => {
  assert.equal(nextBatchStatus('open'), 'handed_over');
  assert.equal(nextBatchStatus('available'), 'closed');
  assert.equal(nextBatchStatus('closed'), null);
  assert.equal(nextBatchStatus('??'), null);
  assert.equal(labelQrPayload({ parcelCode: 'EZ-AB12CD34', orderNumber: 'EZ-1001' }), 'EZIAL|COLIS:EZ-AB12CD34|CMD:EZ-1001');
  assert.equal(labelQrPayload({ parcelCode: null, orderNumber: 'EZ-1001' }), 'EZIAL|COLIS:-|CMD:EZ-1001');
});

test('réglages : ville incomplète, taux manquants, âge du taux', () => {
  assert.equal(cityState({ enabled: true, fromXof: null }), 'incomplete');
  assert.equal(cityState({ enabled: true, fromXof: 9184 }), 'active');
  assert.equal(cityState({ enabled: false, fromXof: 9184 }), 'disabled');
  const fx = [{ currency: 'EUR', effective: 655.957 }, { currency: 'CAD', effective: null }];
  assert.deepEqual(missingFxCurrencies([{ currency: 'EUR' }, { currency: 'CAD' }], fx), ['CAD']);
  assert.deepEqual(missingFxCurrencies([{ currency: 'EUR' }], fx), []);
  const now = new Date('2026-12-01T12:00:00Z');
  assert.equal(fxAgeDays('2026-11-28T11:00:00Z', now), 3);
  assert.equal(fxAgeDays(null, now), null);
});

test('rentabilité : période par défaut, dates, tri ; simulateur : comparaison', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  assert.deepEqual(lastDaysRange(30, now), { fromIso: '2026-11-01T00:00:00.000Z', toIso: '2026-12-01T00:00:00.000Z' });
  assert.equal(dateInputToIso('2026-11-30', true), '2026-11-30T23:59:59.999Z');
  assert.equal(dateInputToIso('2026-11-30'), '2026-11-30T00:00:00.000Z');
  assert.equal(dateInputToIso(''), null);
  assert.deepEqual(sortGroupsByRevenue([{ name: 'A', orders: 1, revenueXof: 10 }, { name: 'B', orders: 3, revenueXof: 30 }]).map((g) => g.name), ['B', 'A']);
  assert.deepEqual(compareScenarios(
    { revenueXof: 10000, supplierCostXof: 6000, internalCostXof: 1500, marginXof: 2500 },
    { revenueXof: 12000, supplierCostXof: 6500, internalCostXof: 1500, marginXof: 4000 }),
  { revenueXof: 2000, supplierCostXof: 500, internalCostXof: 0, marginXof: 1500 });
});

test('état d une ville : incomplète tant qu il manque une information obligatoire', async () => {
  const { cityState } = await import('./adminInternationalCore.ts');
  assert.equal(cityState({ enabled: true, fromXof: 8527, missing: [] }), 'active');
  assert.equal(cityState({ enabled: true, fromXof: 8527, missing: ['point de retrait validé (avec adresse)'] }), 'incomplete');
  assert.equal(cityState({ enabled: false, fromXof: null, missing: ['tarif client / kg'] }), 'incomplete');
});

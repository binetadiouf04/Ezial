import test from 'node:test';
import assert from 'node:assert/strict';
import { parseParcel, yobbalErrorMessage, UUID_RE } from './yobbalGp.ts';

// Exemples officiels (https://docs.pro.yobbal.com/gp/envois/consulter et /gp/erreurs).
const OFFICIAL = { code: 200, status: 'success', requestId: 'req_exemple', data: { parcel: {
  parcelId: '0198f53b-31d7-7000-8000-123456789002', reference: 'YP-2026-1234', createdAt: '2026-12-01T10:00:00.000Z', departureDate: '2026-12-02T10:00:00.000Z',
  departureCountry: 'Sénégal', departureCity: 'Dakar', destinationCountry: 'France', destinationCity: 'Paris',
  currentStatus: { statusCode: 'HANDED_TO_YOBBAL', statusName: 'Colis remis à Yóbbal', statusPosition: 1, statusIsTerminal: false, createdAt: '2026-12-01T12:00:00.000Z' },
  statuses: [{ statusCode: 'HANDED_TO_YOBBAL', statusName: 'Colis remis à Yóbbal', statusPosition: 1, statusIsTerminal: false, createdAt: '2026-12-01T12:00:00.000Z' }] } } };

test('exemple officiel : libellé et historique tels que fournis par Yóbbal', () => {
  const p = parseParcel(OFFICIAL.data.parcel);
  assert.equal(p.reference, 'YP-2026-1234');
  assert.equal(p.currentStatus.name, 'Colis remis à Yóbbal');
  assert.equal(p.statuses.length, 1);
  assert.equal(p.destinationCity, 'Paris');
  assert.ok(UUID_RE.test(p.parcelId));
});

test('aucun premier statut : currentStatus null, historique vide', () => {
  const p = parseParcel({ ...OFFICIAL.data.parcel, currentStatus: null, statuses: [] });
  assert.equal(p.currentStatus, null);
  assert.deepEqual(p.statuses, []);
});

test('réponse invalide : rien d’inventé', () => {
  assert.equal(parseParcel(null), null);
  assert.equal(parseParcel({ reference: 'x' }), null);
});

test('erreurs officielles traduites, requestId conservé, 429 et 503 réessayables', () => {
  const nl = yobbalErrorMessage(404, { code: 404, status: 'error', requestId: 'req_exemple', error: { code: 'GP_ACCOUNT_NOT_LINKED', message: "Ce compte n'est relié à aucun client GP." } });
  assert.match(nl.message, /relié à aucun client GP/);
  assert.equal(nl.requestId, 'req_exemple');
  assert.equal(nl.retryable, false);
  assert.equal(yobbalErrorMessage(429, {}).retryable, true);
  assert.equal(yobbalErrorMessage(503, { error: { code: 'GP_UNAVAILABLE' } }).retryable, true);
  assert.match(yobbalErrorMessage(401, { error: { code: 'INVALID_API_KEY' } }).message, /Clé Yóbbal GP refusée/);
});

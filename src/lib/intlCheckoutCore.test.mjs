// Retrait GP au checkout : présélection, total affiché, téléphone, blocage des articles non expédiables.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidIntlPhone, intlPhoneError, countryFromPhone, defaultPickupPointId, initialSelection, pickupOnArrivalFor,
  intlOrderTotal, ineligibleLines, intlBlockReason, UNSERVED_CITY_MESSAGE,
} from './intlCheckoutCore.ts';

const countries = [
  { code: 'FR', cities: [
    { id: 'paris', name: 'Paris', pickupPoints: [{ id: 'p1' }] },
    { id: 'lyon', name: 'Lyon', pickupPoints: [{ id: 'l1' }, { id: 'l2' }] },
    { id: 'se', name: 'Saint-Étienne', pickupPoints: [] },
  ] },
  { code: 'CA', cities: [{ id: 'mtl', name: 'Montréal', pickupPoints: [{ id: 'm1' }] }] },
];

test('ville de résidence desservie : pays, ville et point unique présélectionnés', () => {
  assert.deepEqual(initialSelection(countries, 'paris'), { countryCode: 'FR', cityId: 'paris', pickupPointId: 'p1', unserved: false });
  // Canada : plus de point de retrait (adresse envoyée par e-mail à l'arrivée), même avec une ville enregistrée sur l'appareil.
  assert.deepEqual(initialSelection(countries, 'Montreal'), { countryCode: 'CA', cityId: 'mtl', pickupPointId: '', unserved: false });
  // Plusieurs points : aucun n'est choisi à la place du client.
  assert.deepEqual(initialSelection(countries, 'LYON'), { countryCode: 'FR', cityId: 'lyon', pickupPointId: '', unserved: false });
  assert.equal(initialSelection(countries, 'saint etienne').cityId, 'se');
});

test('ville de résidence non desservie : signalée, la destination reste au choix du client', () => {
  const sel = initialSelection(countries, 'Lille', '+33612345678');
  assert.equal(sel.unserved, true);
  assert.equal(sel.countryCode, 'FR');
  assert.equal(sel.cityId, '');
  assert.match(UNSERVED_CITY_MESSAGE, /^Votre ville n’est pas encore desservie\. Vous pouvez sélectionner une autre ville pour récupérer votre commande\.$/);
});

test('sans ville de résidence : pays d’après l’indicatif, ville seulement si elle est unique', () => {
  assert.deepEqual(initialSelection(countries, '', '+15145550123'), { countryCode: 'CA', cityId: 'mtl', pickupPointId: '', unserved: false });
  assert.deepEqual(initialSelection(countries, null, '+221771234567'), { countryCode: '', cityId: '', pickupPointId: '', unserved: false });
  assert.deepEqual(initialSelection([countries[1]], null, null), { countryCode: 'CA', cityId: 'mtl', pickupPointId: '', unserved: false });
  assert.deepEqual(initialSelection([], 'Paris'), { countryCode: '', cityId: '', pickupPointId: '', unserved: false });
  assert.equal(countryFromPhone('+33612345678', [{ code: 'CA' }]), null);
  assert.equal(defaultPickupPointId(null), '');
});

test('Canada : aucun point de retrait proposé ni présélectionné (comme une ville à adresse annoncée)', () => {
  const mtl = countries[1].cities[0];
  assert.equal(pickupOnArrivalFor('CA', mtl), true);
  assert.equal(pickupOnArrivalFor('FR', { pickupOnArrival: true }), true);
  assert.equal(pickupOnArrivalFor('FR', countries[0].cities[0]), false);
  assert.equal(pickupOnArrivalFor('', null), false);
  assert.equal(defaultPickupPointId(mtl, 'CA'), '');
  assert.equal(defaultPickupPointId(countries[0].cities[0], 'FR'), 'p1');
  assert.equal(defaultPickupPointId({ ...countries[0].cities[0], pickupOnArrival: true }, 'FR'), '');
});

test('téléphone de la personne qui récupère : même règle que le serveur', () => {
  assert.equal(isValidIntlPhone('+33612345678'), true);
  assert.equal(isValidIntlPhone('+15145550123'), true);
  assert.equal(isValidIntlPhone(' +33612345678 '), true);
  assert.equal(isValidIntlPhone('0612345678'), false);
  assert.equal(isValidIntlPhone('+0612345678'), false);
  assert.equal(isValidIntlPhone('+33 6 12 34 56 78'), false);
  assert.equal(isValidIntlPhone('+123456'), false);
  assert.equal(isValidIntlPhone('+1234567890123456'), false);
  assert.equal(intlPhoneError('+33612345678'), '');
  assert.match(intlPhoneError(''), /Indiquez/);
  assert.match(intlPhoneError('0612'), /format international/);
});

test('total affiché : produits − remises + frais d’expédition, comme le serveur', () => {
  assert.equal(intlOrderTotal(20000, 0, 8527), 28527);
  assert.equal(intlOrderTotal(20000, 2000, 8527), 26527);
  assert.equal(intlOrderTotal(1000, 5000, 8527), 8527);
  assert.equal(intlOrderTotal(20000, 0, null), 20000);
});

test('articles non expédiables : listés, jamais retirés, et la validation est bloquée', () => {
  const lines = [{ productId: 'a' }, { productId: 'b' }, { productId: 'a' }];
  assert.deepEqual(ineligibleLines(lines, []), []);
  assert.deepEqual(ineligibleLines(lines, ['a']), [{ productId: 'a' }, { productId: 'a' }]);
  assert.equal(lines.length, 3);

  const ready = { cityId: 'paris', pickupPointId: 'p1', recipientName: 'Awa Diop', recipientPhone: '+33612345678', quoteLoading: false, quotePriceXof: 8527, ineligibleCount: 0 };
  assert.equal(intlBlockReason(ready), null);
  assert.match(intlBlockReason({ ...ready, ineligibleCount: 1 }), /ne peuvent pas être expédiés/);
  assert.match(intlBlockReason({ ...ready, cityId: '' }), /ville/);
  assert.match(intlBlockReason({ ...ready, pickupPointId: '' }), /point de retrait/);
  assert.match(intlBlockReason({ ...ready, recipientName: ' ' }), /nom/);
  assert.match(intlBlockReason({ ...ready, recipientPhone: '0612' }), /format international/);
  assert.match(intlBlockReason({ ...ready, quoteLoading: true, quotePriceXof: null }), /en cours/);
  assert.match(intlBlockReason({ ...ready, quotePriceXof: null }), /indisponible/);
});

test('indicatif : Maroc, États-Unis, et +1 ambigu entre Canada et États-Unis', () => {
  assert.equal(countryFromPhone('+212612345678', [{ code: 'MA' }, { code: 'FR' }]), 'MA');
  assert.equal(countryFromPhone('+12125550000', [{ code: 'US' }]), 'US');
  assert.equal(countryFromPhone('+15145550000', [{ code: 'CA' }]), 'CA');
  assert.equal(countryFromPhone('+15145550000', [{ code: 'CA' }, { code: 'US' }]), null, '+1 : pas de présélection si les deux sont proposés');
  assert.equal(countryFromPhone('+33 6 12 34 56 78', [{ code: 'FR' }]), 'FR');
});

test('détail de la collecte : « dont collecte : n boutiques × 500 FCFA », rien si la base ne la renvoie pas', async () => {
  const { collectBreakdownText } = await import('./intlCheckoutCore.ts');
  const f = (n) => `${n} FCFA`;
  assert.equal(collectBreakdownText(3, 1500, f), 'dont collecte : 3 boutiques × 500 FCFA');
  assert.equal(collectBreakdownText(1, 500, f), 'dont collecte : 1 boutique × 500 FCFA');
  assert.equal(collectBreakdownText(2, 0, f), null);
  assert.equal(collectBreakdownText(0, 500, f), null);
  assert.equal(collectBreakdownText(Number.NaN, 500, f), null);
});

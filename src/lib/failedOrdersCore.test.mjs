import test from 'node:test';
import assert from 'node:assert/strict';
import { failedOrderLabel, paidAfterwards, paidMessage, reminderMessage } from './failedOrdersCore.ts';

const o = { id: '1', createdAt: '2026-12-25T12:45:00Z', status: 'cancelled', phone: '+221770603859', customerId: 'a' };
test('vente récupérée : payée ensuite, même téléphone ou même compte', () => {
  const later = { createdAt: '2026-12-25T17:54:00Z', phone: '77 060 38 59', customerId: 'b', orderNumber: '85' };
  assert.equal(paidAfterwards(o, [later]).orderNumber, '85');
  assert.equal(paidAfterwards({ ...o, phone: null }, [{ ...later, customerId: 'a' }]).orderNumber, '85');
  assert.equal(paidAfterwards(o, [{ ...later, createdAt: '2026-12-24T10:00:00Z' }]), null, 'une commande payée AVANT ne compte pas');
  assert.equal(paidAfterwards({ ...o, phone: null, customerId: null }, [{ ...later, phone: null, customerId: null }]), null, 'sans téléphone ni compte : jamais rapprochées');
});
test('libellés et message de relance', () => {
  assert.equal(failedOrderLabel('cancelled'), 'Paiement non reçu');
  assert.equal(failedOrderLabel('confirmed'), 'En attente de paiement');
  const link = `https://www.ezial.net/suivi/EZI-261228-000103?cle=${'a'.repeat(64)}`;
  const m = reminderMessage('Amy', ['Robe longue'], { link, total: '16 525 FCFA' });
  assert.match(m, /^Bonjour Amy, [\s\S]*\(Robe longue\) n'a pas abouti[\s\S]*16 525 FCFA[\s\S]*code QR/);
  assert.ok(m.includes(`\n${link}\n`), 'lien seul sur sa ligne : cliquable dans WhatsApp');
  assert.ok(paidMessage('Amy', link).endsWith(link));
});

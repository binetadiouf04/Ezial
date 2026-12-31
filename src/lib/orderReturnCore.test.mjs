import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { customerContactMessage, parseOrderReturnInfo, returnRefund } from './orderReturnCore.ts';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const info = parseOrderReturnInfo({ eligible: true, delivered: true, left: 13503, itemsAmount: 11500, driverGain: 1503, incident: { reason: 'Commande retournée', reportedAt: 'x' }, paidOut: [{ name: 'A', amount: 9000 }, null] });

test('retour : elle choisit le montant, jamais plus que ce qui a été payé, rien de choisi d’avance', () => {
  assert.equal(returnRefund(null, '', info), null);
  assert.equal(returnRefund('all', '', info), 13503);
  assert.equal(returnRefund('items', '', info), 11500);
  assert.equal(returnRefund('none', '', info), 0);
  assert.equal(returnRefund('other', '5 000', info), 5000);
  for (const bad of ['', '0', '13504', 'abc', '12.5']) assert.equal(returnRefund('other', bad, info), null);
  assert.equal(info.paidOut.length, 1);
  assert.equal(parseOrderReturnInfo(null), null);
});

test('WhatsApp à la cliente : message simple avec son numéro de commande', () => {
  assert.equal(customerContactMessage('Deborah', 'EZI-261230-000128'), 'Bonjour Deborah, c’est Ezial, au sujet de votre commande n° 128.');
  assert.equal(customerContactMessage('Client', 'EZI-261230-000128'), 'Bonjour, c’est Ezial, au sujet de votre commande n° 128.');
});

test('base : réservé à l’administration, aucun argent envoyé, signalement du livreur transmis', () => {
  const sql = read('../../docs/sql/commande-retournee.sql');
  assert.equal(sql.match(/perform ezial_private\.assert_admin\(\);/g).length, 3);
  assert.equal(sql.match(/revoke all on function [^;]+ from public, anon;/g).length, 4);
  assert.match(sql, /m\.driver_id is distinct from \(select auth\.uid\(\)\)/);
  assert.match(sql, /perform public\.notify_admins\('delivery_problem'/);
  assert.doesNotMatch(sql, /status = 'authorized'|admin_authorize_customer_refund|reversal_requested|kick_/); // préparé, jamais envoyé
  assert.match(read('../pro/ProContext.tsx'), /driver_report_problem/);
  assert.match(read('../pro/pages/driver/DriverMissionDetail.tsx'), /'Commande retournée'/);
});

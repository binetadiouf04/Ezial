import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseClaimReturnInfo, returnAmount, returnMessage, returnProgress } from './claimReturnCore.ts';

const sql = readFileSync(new URL('../../docs/sql/retour-livreur.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
const body = (name) => sql.split(`function ${name}(`)[1].split('end $$')[0];

test('retour accepté : lecture et somme choisie, jamais plus que le reste', () => {
  const i = parseClaimReturnInfo({ eligible: true, firstName: ' Awa ', provider: 'wave', left: 16499, maxAuto: 25000, items: [{ id: 'a', name: 'Robe', amount: 8000, options: null }, null], pickup: null });
  assert.equal(i.firstName, 'Awa'); assert.equal(i.items.length, 1); assert.equal(i.pickup, null);
  assert.equal(returnAmount('8 000', i.left), 8000); assert.equal(returnAmount('16500', i.left), null); assert.equal(returnAmount('0', i.left), null); assert.equal(returnAmount('', i.left), null); assert.equal(returnAmount('8,5', i.left), null);
  assert.equal(parseClaimReturnInfo(null), null);
});

test('retour accepté : message et avancement', () => {
  const m = returnMessage('Mbissine', 'Robe courte léopard effet corset', 8000);
  assert.match(m, /^Bonjour Mbissine, merci pour votre message\. Je suis désolée pour la robe\. Votre retour est accepté : vous serez remboursée de 8 000 FCFA dès qu’on l’aura récupérée\. Le livreur vous contactera/);
  assert.match(returnMessage('', 'Sac', 500), /^Bonjour, .*votre article.*récupéré\./);
  assert.match(returnMessage('Awa', 'Sac', 7000, 1000), /remboursée de 7 000 FCFA dès qu’on l’aura récupéré \(les 1 000 FCFA de frais de retour sont déjà retirés\)\. Le livreur/);
  assert.doesNotMatch(m, /frais de retour/);
  const p = { status: 'available', driverName: 'Pierre', collected: false, amount: 8000, refundStatus: 'pending_authorization' };
  assert.match(returnProgress(p), /Pierre n’a pas encore accepté/); assert.match(returnProgress({ ...p, status: 'accepted' }), /va récupérer/);
  assert.match(returnProgress({ ...p, collected: true }), /Remboursements/); assert.match(returnProgress({ ...p, refundStatus: 'paid' }), /envoyé/);
});

test('retour accepté : l’argent ne part qu’une fois, après la récupération, sous le plafond', () => {
  const collected = body('ezial_private.return_collected');
  assert.match(collected, /r\.status <> 'pending_authorization' then return/);
  assert.match(collected, /refund_auto_ok\(r\.provider, r\.amount, r\.recipient_phone\) then\s+update public\.customer_refunds set status = 'authorized'/);
  assert.match(body('public.driver_pickup_stop_done'), /p\.driver_id = v and p\.status = 'accepted'[\s\S]*return_collected/);
  const accept = body('public.admin_accept_return');
  assert.match(accept, /assert_admin\(\)/); assert.match(accept, /p_amount > v_left/); assert.doesNotMatch(accept, /'authorized'/);
  assert.match(sql, /revoke all on function ezial_private\.return_collected\(uuid\) from public, anon, authenticated/);
});

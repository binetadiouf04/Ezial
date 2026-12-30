import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missionAmountsLabel, parseMissionAmounts } from './missionAmountsCore.ts';

test('sans permission (réponse vide ou erreur) : aucun montant', () => {
  assert.equal(parseMissionAmounts([]).size, 0);
  assert.equal(parseMissionAmounts(null).size, 0);
  assert.equal(parseMissionAmounts([{ mission_id: 'a', delivery_price: 'x', driver_gain: 1 }]).size, 0);
});

test('prix et gain affichés, sans répéter un montant identique', () => {
  const m = parseMissionAmounts([{ mission_id: 'a', delivery_price: 1503, driver_gain: 1503 }, { mission_id: 'b', delivery_price: 2000, driver_gain: 1500 }]);
  assert.deepEqual(missionAmountsLabel(m.get('a')), { gain: 'Votre gain : 1 503 FCFA', price: 'Tout le prix de la livraison' });
  assert.deepEqual(missionAmountsLabel(m.get('b')), { gain: 'Votre gain : 1 500 FCFA', price: 'Prix de la livraison : 2 000 FCFA' });
});

test('le serveur décide qui voit : éteint par défaut, réservé à l’administration, jamais aux anonymes', () => {
  const sql = readFileSync(new URL('../../docs/sql/livreur-voir-montants.sql', import.meta.url), 'utf8');
  assert.match(sql, /show_amounts boolean not null default false/);
  assert.match(sql, /and d\.show_amounts\) then return; end if;/);
  assert.equal((sql.match(/perform ezial_private\.assert_admin\(\);/g) ?? []).length, 2);
  assert.equal((sql.match(/from public, anon;/g) ?? []).length, 3);
  assert.doesNotMatch(sql, /update public\.(delivery_missions|orders)/);
});

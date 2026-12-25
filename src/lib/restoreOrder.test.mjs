// Rétablir une commande annulée (docs/sql/retablir-commande.sql) : garde-fous serveur et bouton de l'Admin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync('docs/sql/retablir-commande.sql', 'utf8');
const page = readFileSync('src/pro/pages/admin/AdminOrderDetail.tsx', 'utf8');

test('fonctions réservées à l’Admin, jamais ouvertes au public', () => {
  for (const fn of ['admin_restore_order_shop', 'admin_restorable_order_shops']) {
    const body = sql.slice(sql.indexOf(`function public.${fn}(`));
    assert.match(body.slice(0, 400), /security definer set search_path = ''[\s\S]*assert_admin\(\)/);
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\(uuid\\) from public, anon;`));
  }
  assert.match(sql, /revoke all on function ezial_private\.restore_order_shop\(uuid, uuid\) from public, anon, authenticated;/);
});

test('refus quand l’argent est déjà parti (ou incertain), et copie gardée avant de retirer l’annulation', () => {
  assert.match(sql, /r\.status in \('processing', 'uncertain', 'paid'\) then\s+raise exception/);
  assert.match(sql, /c\.refund_status = 'refunded' then raise exception/);
  assert.ok(sql.indexOf("'order_shop_restored'") < sql.indexOf('delete from public.order_shop_cancellations'));
});

test('bouton : seulement si le serveur l’autorise, avec confirmation et avertissement', () => {
  assert.match(page, /shop\.canRestore && restoring\?\.id !== shop\.orderShopId/);
  assert.match(page, /Oui, rétablir/);
  assert.match(page, /déjà rendu l’argent vous-même/);
});

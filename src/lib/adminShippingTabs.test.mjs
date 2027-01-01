import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// « Livraisons » et « Pick up » existaient sans aucun bouton pour y aller (1er janv. 2027) : chaque onglet doit être dans le menu et ouvrir son écran.
const hub = readFileSync(new URL('../pro/pages/admin/AdminShippingHub.tsx', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../pro/layouts/AdminLayout.tsx', import.meta.url), 'utf8');

test('« Livraison et expédition » : chaque onglet a son bouton, son écran et sa route', () => {
  assert.match(layout, /route: SHIPPING_HUB_ROUTE, label: 'Livraison et expédition'/);
  for (const id of ['livraisons', 'pickup', 'gp', 'livreurs', 'destinations']) {
    assert.ok(hub.includes(`{ id: '${id}', label:`), `bouton ${id}`);
    assert.ok(hub.includes(`{tab === '${id}' &&`), `écran ${id}`);
    assert.ok(layout.includes(`<AdminShippingHub tab="${id}" />`), `route ${id}`);
  }
});

test('Les liens des notifications ouvrent toujours Livraisons et Pick up', () => {
  assert.match(layout, /'\/admin\/livraisons'\) return <AdminShippingHub tab="livraisons" \/>/);
  const pickup = layout.indexOf("'/admin/livraisons/pickup') return <AdminShippingHub tab=\"pickup\" />");
  assert.ok(pickup > 0 && pickup < layout.indexOf('if (deliveryDetailMatch)'));
});

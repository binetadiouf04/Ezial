import test from 'node:test';
import assert from 'node:assert/strict';
import { coverCrop, isTooSmallForFormat } from './imageCrop.ts';

const ratio = (r) => r.sw / r.sh;
test('recadrage : proportions exactes pour chaque format de bannière', () => {
  for (const [w, h] of [[750, 600], [1024, 520], [1600, 600]]) {
    for (const [sw, sh] of [[4000, 3000], [1200, 1800], [1600, 600], [900, 900]]) {
      const r = coverCrop(sw, sh, w, h);
      assert.ok(Math.abs(ratio(r) - w / h) < 0.01, `${sw}x${sh} -> ${w}x${h}`);
      assert.ok(r.sx >= 0 && r.sy >= 0 && r.sx + r.sw <= sw && r.sy + r.sh <= sh);
    }
  }
});
test('recadrage : centré par défaut, bords respectés', () => {
  assert.deepEqual(coverCrop(2000, 1000, 1000, 1000), { sx: 500, sy: 0, sw: 1000, sh: 1000 });
  assert.deepEqual(coverCrop(1000, 2000, 1000, 1000, 0.5, 0), { sx: 0, sy: 0, sw: 1000, sh: 1000 });
  assert.deepEqual(coverCrop(1000, 2000, 1000, 1000, 0.5, 1), { sx: 0, sy: 1000, sw: 1000, sh: 1000 });
});
test('image trop petite pour le format', () => {
  assert.equal(isTooSmallForFormat(500, 1600), true);
  assert.equal(isTooSmallForFormat(900, 1600), false);
});

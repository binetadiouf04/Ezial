import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Règle permanente (19 déc. 2026) : toute photo est réduite avant son envoi dans le stockage.
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test("l'envoi des photos de produit réduit toujours l'image (photo, photo d'origine, vignette)", () => {
  const src = read('./supabaseSellerProducts.ts');
  assert.match(src, /reduceImageForUpload\(rawFile/);
  assert.match(src, /import \{[^}]*reduceImageForUpload[^}]*\} from '@\/utils\/imageOptimize'/);
});

test("les photos d'avis sont réduites avant l'envoi", () => {
  const src = read('./supabaseReviews.ts');
  assert.match(src, /reduceImageForUpload\(input\.photos\[i\]/);
});

test('la réduction a un plafond de poids et épargne vidéos et SVG', () => {
  const src = read('../utils/imageOptimize.ts');
  assert.match(src, /MAX_UPLOAD_IMAGE_BYTES = 300 \* 1024/);
  assert.match(src, /file.type === 'image\/svg\+xml'\) return file/);
});

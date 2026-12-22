// Recadrage automatique d'une image au format EXACT d'une bannière (centré, sans déformer) : l'administratrice choisit
// n'importe quelle photo, le site la découpe aux bonnes proportions. Partie pure testée : imageCrop.test.mjs.

export interface CropRect { sx: number; sy: number; sw: number; sh: number }

/** Plus grand rectangle de proportions dw:dh contenu dans l'image source, centré (position 0 à 1 : 0 = haut/gauche, 1 = bas/droite). */
export function coverCrop(srcW: number, srcH: number, dstW: number, dstH: number, focusX = 0.5, focusY = 0.5): CropRect {
  const target = dstW / dstH;
  const source = srcW / srcH;
  let sw = srcW;
  let sh = srcH;
  if (source > target) sw = Math.round(srcH * target);
  else sh = Math.round(srcW / target);
  sw = Math.min(srcW, Math.max(1, sw));
  sh = Math.min(srcH, Math.max(1, sh));
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return { sx: Math.round((srcW - sw) * clamp(focusX)), sy: Math.round((srcH - sh) * clamp(focusY)), sw, sh };
}

/** Image trop petite pour le format (moins de la moitié de la largeur voulue) : la bannière serait floue. */
export function isTooSmallForFormat(srcW: number, dstW: number): boolean {
  return srcW < dstW * 0.5;
}

/** Découpe l'image aux proportions dw:dh et la renvoie en WebP à la taille dw×dh (réduite si l'originale est plus petite). */
export async function cropImageToFormat(file: File, dstW: number, dstH: number): Promise<{ file: File; srcW: number; srcH: number } | { error: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') return { error: 'Choisissez une photo (JPEG, PNG ou WebP).' };
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { return { error: 'Cette image ne peut pas être lue. Essayez une autre photo.' }; }
  const { sx, sy, sw, sh } = coverCrop(bitmap.width, bitmap.height, dstW, dstH);
  const scale = Math.min(1, sw / dstW);
  const outW = Math.max(1, Math.round(dstW * scale));
  const outH = Math.max(1, Math.round(dstH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) { bitmap.close?.(); return { error: 'Votre navigateur ne peut pas recadrer cette image.' }; }
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, outW, outH);
  const srcW = bitmap.width; const srcH = bitmap.height;
  bitmap.close?.();
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
  if (!blob) return { error: 'Recadrage impossible. Essayez une autre photo.' };
  return { file: new File([blob], `banniere-${dstW}x${dstH}.webp`, { type: 'image/webp' }), srcW, srcH };
}

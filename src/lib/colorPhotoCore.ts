// Photo par couleur : la photo montrée partout (panier, paiement, suivi, commandes) est celle de la couleur choisie.
// Sans import : testé tel quel par node (src/lib/colorPhotoCore.test.mjs).

/** Sans couleur, la senteur joue le même rôle (huiles, parfums). Même ordre que ezial_private.variant_color en base (docs/sql/photo-par-couleur.sql). */
const COLOR_KEYS = ['Couleur', 'Couleur / Teinte', 'Couleur / Imprimé', 'Motif / Imprimé', 'Senteur'];

export function variantColor(attributes: Record<string, unknown> | null | undefined): string | undefined {
  for (const key of COLOR_KEYS) {
    const value = attributes?.[key];
    if (typeof value === 'string' && value) return value;
  }
  return undefined;
}

interface PhotoProduct {
  images: string[];
  thumbnailUrl?: string;
  media?: { url: string; type: 'image' | 'video'; thumbnailUrl?: string }[];
  colorMediaIndex?: Record<string, number>;
}

/** Photo de la couleur choisie, sinon la photo principale. */
export function productPhoto(product: PhotoProduct | null | undefined, options?: Record<string, unknown> | null): string {
  if (!product) return '';
  const color = variantColor(options);
  const index = color === undefined ? undefined : product.colorMediaIndex?.[color];
  const photo = index === undefined ? undefined : product.media?.[index];
  if (photo && photo.type === 'image') return photo.thumbnailUrl || photo.url;
  return product.thumbnailUrl || product.images[0] || '';
}

interface ColorPhoto { key: string; kind: 'image' | 'video'; color?: string | null }

/** Couleur encore proposée par la vendeuse : une couleur retirée du produit ne reste pas sur la photo. */
export function photoColor(photo: { color?: string | null }, colors: string[]): string | null {
  return photo.color && colors.includes(photo.color) ? photo.color : null;
}

/** Toucher une photo dans la ligne d'une couleur : elle prend cette couleur, ou la perd si elle l'avait déjà. */
export function togglePhotoColor<T extends ColorPhoto>(photos: T[], key: string, color: string): T[] {
  return photos.map((p) => (p.key === key && p.kind === 'image' ? { ...p, color: p.color === color ? null : color } : p));
}

export function colorsWithoutPhoto(colors: string[], photos: ColorPhoto[]): string[] {
  return colors.filter((c) => !photos.some((p) => p.kind === 'image' && p.color === c));
}

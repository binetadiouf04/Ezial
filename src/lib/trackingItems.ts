import type { Product } from '@/data/products';
import { getShop } from '@/data/shops';
import type { TrackItem } from './trackingCore';

// Conversion des produits, lignes de panier et lignes de commande du site en articles de suivi (voir trackingCore.ts).
// Identifiant d'article = référence du produit (EZ-XXX-0000), stable et lisible dans Google Analytics et Meta.

export function productToTrackItem(p: Product, quantity?: number, variant?: string): TrackItem {
  return {
    id: p.reference || p.id, name: p.name, price: p.price, quantity, category: p.category, subcategory: p.subcategory,
    shop: getShop(p.shopId)?.name, variant,
  };
}

interface LineLike { productId: string; quantity: number; variants?: Record<string, string>; unitPrice?: number; productName?: string }

export function lineToTrackItem(line: LineLike, catalog: readonly Product[]): TrackItem {
  const p = catalog.find((c) => c.id === line.productId);
  const variant = Object.values(line.variants ?? {}).filter(Boolean).join(' / ') || undefined;
  if (p) return { ...productToTrackItem(p, line.quantity, variant), price: line.unitPrice ?? p.price };
  return { id: line.productId, name: line.productName ?? 'Produit', price: line.unitPrice ?? 0, quantity: line.quantity, variant };
}

export const linesToTrackItems = (lines: readonly LineLike[], catalog: readonly Product[]): TrackItem[] => lines.map((l) => lineToTrackItem(l, catalog));

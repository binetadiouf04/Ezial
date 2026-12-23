import type { Product } from '@/data/products';
import type { Shop } from '@/data/shops';

// Boutiques présentées au public (liste « Toutes les boutiques », recherche, suggestions) : seulement celles qui ont au moins
// un produit en vente. Une boutique sans produit reste active (son vendeur la prépare, son lien direct fonctionne) mais n'est
// pas mise en avant : elle apparaît toute seule dès son premier produit publié.
export function shopsWithProducts(shops: readonly Shop[], products: readonly Pick<Product, 'shopId'>[]): Shop[] {
  const withProducts = new Set(products.map((p) => p.shopId));
  return shops.filter((s) => withProducts.has(s.id));
}

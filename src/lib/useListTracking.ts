import { useCallback, useEffect, useRef } from 'react';
import type { Product } from '@/data/products';
import { trackCommerce } from './tracking';
import { productToTrackItem } from './trackingItems';

/**
 * Suivi d'une liste de produits : « liste affichée » (une fois par liste et par contenu, jamais à chaque rendu) et
 * « produit choisi » au clic sur une carte. Sans listId, aucun suivi.
 */
export function useListTracking(listId: string | undefined, listName: string | undefined, products: readonly Product[]) {
  const sent = useRef('');
  const key = listId ? `${listId}:${products.slice(0, 40).map((p) => p.id).join(',')}` : '';
  useEffect(() => {
    if (!listId || !listName || products.length === 0 || sent.current === key) return;
    sent.current = key;
    trackCommerce({ type: 'view_item_list', listId, listName, items: products.slice(0, 40).map((p) => productToTrackItem(p)) });
    // key résume le contenu de la liste
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return useCallback((product: Product, index: number) => {
    if (!listId || !listName) return;
    trackCommerce({ type: 'select_item', listId, listName, item: productToTrackItem(product), index });
  }, [listId, listName]);
}

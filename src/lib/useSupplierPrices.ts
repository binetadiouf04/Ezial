import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { groupSupplierPrices, NO_SUPPLIER_PRICES, type SupplierPrices } from './supplierPricesCore';

/**
 * Prix fournisseur des commandes affichées (identifiants de commande, ou de part de boutique dans Ezial Pro). La base ne répond
 * qu'à la propriétaire d'Ezial Boutique et à l'administration ; pour toute autre personne : vide, et rien ne s'affiche.
 */
export function useSupplierPrices(ids: readonly string[], enabled = true, version?: unknown): SupplierPrices {
  const [prices, setPrices] = useState<SupplierPrices>(NO_SUPPLIER_PRICES);
  const key = enabled ? ids.join(',') : '';
  useEffect(() => {
    if (!key) { setPrices(NO_SUPPLIER_PRICES); return; }
    let alive = true;
    const all = key.split(',');
    const chunks = Array.from({ length: Math.ceil(all.length / 200) }, (_, i) => all.slice(i * 200, (i + 1) * 200));
    void Promise.all(chunks.map((c) => supabase.rpc('order_supplier_prices', { p_ids: c }))).then((res) => {
      if (alive) setPrices(groupSupplierPrices(res.flatMap((r) => (r.error || !Array.isArray(r.data) ? [] : r.data))));
    });
    return () => { alive = false; };
  }, [key, version]);
  return prices;
}

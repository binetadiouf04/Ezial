import { supabase } from './supabaseClient';
import { shouldRecordInteraction } from './productInteractionsCore';

// Vues de fiche et ajouts au panier des clients connectés, pour les tendances
// (record_product_interaction : une ligne au plus par client, produit, type et
// jour ; administrateurs, testeurs et propriétaires ignorés par le serveur).
// Jamais bloquant : une erreur est sans effet sur la page.

const sent = new Set<string>();

export function recordProductInteraction(productId: string, kind: 'view' | 'cart'): void {
  if (typeof window === 'undefined' || !productId) return;
  const key = `${kind}:${productId}`;
  if (sent.has(key)) return;
  const env = {
    hostname: window.location.hostname,
    pathname: window.location.pathname,
    search: window.location.search,
    userAgent: navigator.userAgent,
    webdriver: navigator.webdriver === true,
  };
  if (!shouldRecordInteraction(env)) return;
  sent.add(key);
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) { sent.delete(key); return; }
      const { error } = await supabase.rpc('record_product_interaction', { p_product_id: productId, p_kind: kind });
      if (error) sent.delete(key);
    } catch {
      sent.delete(key);
    }
  })();
}

import { supabase } from './supabaseClient';
import { shouldRecordInteraction } from './productInteractionsCore';

// Vues de fiche et ajouts au panier pour les tendances : clients connectés et
// visiteurs (identifiant aléatoire gardé sur l'appareil, aucune donnée
// personnelle). record_product_interaction : une ligne au plus par personne,
// produit, type et jour ; administrateurs, testeurs et propriétaires ignorés.
// Jamais bloquant : une erreur est sans effet sur la page.

const sent = new Set<string>();
const VISITOR_KEY = 'ezial_visitor_id';

function visitorId(): string | null {
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
      id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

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
      const visitor = data.session ? null : visitorId();
      if (!data.session && !visitor) { sent.delete(key); return; }
      const { error } = await supabase.rpc('record_product_interaction', { p_product_id: productId, p_kind: kind, p_visitor: visitor });
      if (error) sent.delete(key);
    } catch {
      sent.delete(key);
    }
  })();
}

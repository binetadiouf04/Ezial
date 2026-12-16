import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { isPendingAvailability } from './productAvailabilityCore';

// Produits du stock propre d'Ezial pas encore disponibles (public_pending_products :
// id et date seulement). Lu une fois par chargement de page et partagé. Si la
// fonction est indisponible (migration pas encore appliquée, réseau), la liste est
// vide et la fiche garde « Ajouter au panier » : create_order() refuse de toute
// façon un produit pas encore disponible, avec la date.

let pending: Promise<Map<string, string>> | null = null;

export function fetchPendingProducts(): Promise<Map<string, string>> {
  if (!pending) {
    pending = (async () => {
      try {
        const { data, error } = await supabase.rpc('public_pending_products');
        if (error || !Array.isArray(data)) { pending = null; return new Map(); }
        const map = new Map<string, string>();
        for (const row of data as { product_id?: string; available_from?: string }[]) {
          if (row.product_id && row.available_from) map.set(row.product_id, row.available_from);
        }
        return map;
      } catch {
        pending = null;
        return new Map();
      }
    })();
  }
  return pending;
}

/** Date de disponibilité future du produit (ISO), ou null s'il est commandable. */
export function useProductPendingDate(productId: string | undefined): string | null {
  const [date, setDate] = useState<string | null>(null);
  useEffect(() => {
    setDate(null);
    if (!productId) return;
    let cancelled = false;
    void fetchPendingProducts().then((map) => {
      if (cancelled) return;
      const iso = map.get(productId) ?? null;
      setDate(iso && isPendingAvailability(iso) ? iso : null);
    });
    return () => { cancelled = true; };
  }, [productId]);
  return date && isPendingAvailability(date) ? date : null;
}

/** Le client connecté a-t-il déjà demandé à être prévenu (RLS : ses alertes seulement) ? */
export async function fetchMyAvailabilityAlert(productId: string): Promise<boolean> {
  try {
    const { data, error } = await supabase.from('product_availability_alerts').select('id').eq('product_id', productId).limit(1);
    return !error && Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

export type AlertStatus = 'subscribed' | 'already' | 'available';

export async function subscribeAvailabilityAlert(productId: string): Promise<{ status?: AlertStatus; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('subscribe_availability_alert', { p_product_id: productId });
    if (error) return { error: error.message || 'Impossible d’activer l’alerte. Réessayez.' };
    if (data === 'subscribed' || data === 'already' || data === 'available') return { status: data };
    return { error: 'Impossible d’activer l’alerte. Réessayez.' };
  } catch {
    return { error: 'Connexion impossible. Réessayez.' };
  }
}

// Demande faite avant la connexion : retenue sur cet appareil, puis enregistrée dès
// que le client est connecté (même onglet).
const PENDING_ALERT_KEY = 'ezial-pending-availability-alert';

export function rememberPendingAlert(productId: string): void {
  try { sessionStorage.setItem(PENDING_ALERT_KEY, productId); } catch { /* stockage indisponible */ }
}

export function takePendingAlert(productId: string): boolean {
  try {
    if (sessionStorage.getItem(PENDING_ALERT_KEY) !== productId) return false;
    sessionStorage.removeItem(PENDING_ALERT_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Ezial Admin : date de disponibilité du stock propre d'Ezial (null = disponible). */
export async function adminSetProductAvailableFrom(productId: string, availableFrom: string | null): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('admin_set_product_available_from', { p_product_id: productId, p_available_from: availableFrom });
  return error ? { error: error.message || 'Enregistrement impossible. Réessayez.' } : {};
}

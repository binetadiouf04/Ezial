import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';
import { anonymousSignInsAllowed, readTrackResult, trackingLink, type TrackResult } from './guestCheckoutCore';

// Commande sans compte : session Supabase « invitée » (anonyme), propre à cet appareil. Le client garde les mêmes règles de
// sécurité qu'un compte (RLS, prix et stock revérifiés par create_order). docs/sql/commande-sans-compte.sql.

const PENDING_CLAIM_KEY = 'ezial-guest-claim-v1';
let allowed: Promise<boolean> | null = null;

/** Vrai si le réglage Supabase est activé. En cas de panne de lecture : vrai (la création de session tranchera). */
function guestCheckoutAllowed(): Promise<boolean> {
  allowed ??= (async () => {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const apikey = import.meta.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !apikey) return false;
    const stop = new AbortController();
    const timer = window.setTimeout(() => stop.abort(), 4000);
    try {
      const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey }, signal: stop.signal });
      if (!res.ok) throw new Error(String(res.status));
      return anonymousSignInsAllowed(await res.json());
    } catch {
      allowed = null; // relu à la prochaine demande
      return true;
    } finally { window.clearTimeout(timer); }
  })();
  return allowed;
}

export type GuestAvailability = 'checking' | 'open' | 'closed';

export function useGuestCheckout(needed: boolean): GuestAvailability {
  const [state, setState] = useState<GuestAvailability>('checking');
  useEffect(() => {
    if (!needed) return;
    let cancelled = false;
    void guestCheckoutAllowed().then((ok) => { if (!cancelled) setState(ok ? 'open' : 'closed'); });
    return () => { cancelled = true; };
  }, [needed]);
  return state;
}

export async function openGuestSession(input: { firstName: string; lastName: string; phone: string }): Promise<{ error?: string }> {
  const { data, error } = await supabase.auth.signInAnonymously({
    options: { data: { role: 'customer', first_name: input.firstName.trim(), last_name: input.lastName.trim(), phone: input.phone.trim() } },
  });
  if (!error && data.session) return {};
  console.warn('[commande sans compte]', error?.message);
  return { error: error?.status === 429 ? 'Trop de demandes en ce moment. Réessayez dans quelques minutes, ou connectez-vous.' : 'Connexion impossible. Réessayez, ou connectez-vous.' };
}

// ------------------------------------------------------ rattachement au compte

/** Session invitée en cours : jeton secret qui permettra au futur compte de reprendre ses commandes. null pour un compte. */
export async function prepareGuestClaim(): Promise<string | null> {
  try {
    const { data: s } = await supabase.auth.getSession();
    if (!s.session?.user.is_anonymous) return null;
    const { data, error } = await supabase.rpc('create_guest_claim');
    if (error || typeof data !== 'string') return null;
    try { localStorage.setItem(PENDING_CLAIM_KEY, data); } catch { /* le jeton part aussi avec le compte */ }
    return data;
  } catch { return null; }
}

/** Compte connecté : reprend les commandes, favoris et adresses de la session invitée (jeton de cet appareil ou du compte). */
export async function claimGuestOrders(token?: string | null): Promise<void> {
  let stored: string | null = null;
  try { stored = localStorage.getItem(PENDING_CLAIM_KEY); } catch { /* sans stockage */ }
  for (const t of new Set([token, stored])) {
    if (!t) continue;
    try {
      const { error } = await supabase.rpc('claim_guest_orders', { p_token: t });
      // Refus définitif ou réussite : le jeton n'a plus d'usage. Erreur réseau : gardé, réessayé à la prochaine ouverture.
      if (!error && t === stored) localStorage.removeItem(PENDING_CLAIM_KEY);
    } catch { /* réessayé à la prochaine ouverture */ }
  }
}

// ------------------------------------------------------ suivi

export async function fetchTrackingLink(supabaseOrderId: string, orderNumber: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('my_order_tracking_key', { p_order_id: supabaseOrderId });
  return error || typeof data !== 'string' ? null : trackingLink(orderNumber, data);
}

/** Page de retour du paiement, ouverte dans un autre navigateur : clé de suivi d'une commande sans compte déjà payée. */
export async function fetchKeyFromPayment(paymentRef: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('payment_tracking_key', { p_ref: paymentRef });
    return error || typeof data !== 'string' ? null : data;
  } catch { return null; }
}

export async function trackOrder(orderNumber: string, by: { key: string } | { phone: string }): Promise<TrackResult> {
  try {
    const { data, error } = await supabase.rpc('track_order', { p_order_number: orderNumber, p_key: 'key' in by ? by.key : null, p_phone: 'phone' in by ? by.phone : null });
    return error ? 'error' : readTrackResult(data);
  } catch { return 'error'; }
}

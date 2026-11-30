import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';

// Paiement par carte bancaire (Visa / Mastercard) côté site, via la page de paiement sécurisée Bictorys.
//   * la page est créée par la fonction Edge card-payments (route /initiate) (clés Bictorys uniquement côté serveur) ;
//   * la carte est saisie UNIQUEMENT sur la page Bictorys (3-D Secure compris) : le site ne voit jamais
//     de données bancaires ;
//   * le site ne déclare JAMAIS un paiement réussi : seule la base, après le webhook Bictorys et la
//     vérification du statut auprès de Bictorys, passe la commande à « payée ».

export const CARD_INITIATE_FUNCTION = 'card-payments/initiate';

export interface CardSession {
  transactionId: string;
  url: string;
}

/** Seule une adresse https sans identifiants intégrés est ouverte. */
export function isSafeCheckoutUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** La carte est-elle proposée au client connecté ? (base : interrupteur Admin + API Bictorys vérifiée.) Jamais en cas de doute. */
export async function fetchCardPaymentAvailable(): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('card_payment_available');
    return !error && data === true;
  } catch {
    return false;
  }
}

/** Crée (ou réutilise si elle est encore valable) la page de paiement Bictorys de la commande. */
export async function startCardPayment(orderId: string): Promise<{ session: CardSession } | { error: string }> {
  const { data, error } = await supabase.functions.invoke(CARD_INITIATE_FUNCTION, { body: { orderId } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const body = await error.context.json();
        if (typeof body?.error === 'string') return { error: body.error };
      } catch { /* réponse illisible : message générique ci-dessous */ }
    }
    return { error: 'Le paiement par carte n’a pas pu être lancé. Vérifiez votre connexion et réessayez.' };
  }
  if (typeof data?.transactionId !== 'string' || !isSafeCheckoutUrl(data?.checkoutUrl)) {
    return { error: 'La page de paiement par carte n’a pas pu s’ouvrir. Réessayez dans un instant.' };
  }
  return { session: { transactionId: data.transactionId, url: data.checkoutUrl } };
}

/** Page Bictorys encore valable déjà créée pour cette commande (rechargement) : aucun appel à Bictorys. */
export async function fetchOpenCardSession(orderId: string): Promise<CardSession | null> {
  const { data, error } = await supabase
    .from('payment_transactions')
    .select('id, checkout_url, expires_at')
    .eq('order_id', orderId)
    .eq('provider', 'card')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data || !isSafeCheckoutUrl(data.checkout_url)) return null;
  if (typeof data.expires_at === 'string' && Date.parse(data.expires_at) <= Date.now()) return null;
  return { transactionId: data.id as string, url: data.checkout_url };
}

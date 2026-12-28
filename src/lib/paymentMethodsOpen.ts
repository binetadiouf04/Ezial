import { supabase } from './supabaseClient';

// Moyens de paiement réellement ouverts pour ce client (fonction serveur
// payment_methods_open : interrupteurs Wave / Orange Money, comptes testeurs).
// null = inconnu (fonction absente ou erreur) : le site garde alors la liste
// par défaut, et la base refuse de toute façon un moyen fermé.
import type { OpenPaymentMethods } from './paymentMethodsOpenCore';
export type { OpenPaymentMethods } from './paymentMethodsOpenCore';
export { selectedMethodId, visibleMethodIds } from './paymentMethodsOpenCore';

export async function fetchOpenPaymentMethods(): Promise<OpenPaymentMethods | null> {
  const { data, error } = await supabase.rpc('payment_methods_open');
  if (error || !data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  return { wave: d.wave === true, orangeMoney: d.orangeMoney === true, waveUnavailable: d.waveUnavailable === true };
}


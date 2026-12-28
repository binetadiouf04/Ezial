import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { isWaveLink } from './orderPayment';
import { toQr, type OrangeQr } from './supabaseOrangeMoney';

// Paiement par lien privé (fonction Edge order-pay) : la clé du lien remplace la connexion.
export type LinkPayment = { kind: 'wave'; url: string } | { kind: 'orange_money'; qr: OrangeQr };

export async function startLinkPayment(orderNumber: string, key: string, provider: 'wave' | 'orange_money'): Promise<LinkPayment | { error: string }> {
  const { data, error } = await supabase.functions.invoke('order-pay', { body: { orderNumber, key, provider } });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const body = await error.context.json();
        if (typeof body?.error === 'string') return { error: body.error };
      } catch { /* message générique ci-dessous */ }
    }
    return { error: 'Connexion impossible. Vérifiez votre réseau et réessayez.' };
  }
  if (provider === 'wave') return isWaveLink(data?.checkoutUrl) ? { kind: 'wave', url: data.checkoutUrl } : { error: 'La page Wave n’a pas pu s’ouvrir. Réessayez.' };
  const qr = toQr(String(data?.transactionId ?? ''), data?.checkoutData, data?.expiresAt);
  return qr ? { kind: 'orange_money', qr } : { error: 'Orange Money n’a pas renvoyé de QR code. Réessayez.' };
}

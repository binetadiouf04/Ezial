import { supabase } from './supabaseClient';

// WhatsApp des vendeurs, activé par l'administratrice (docs/sql/whatsapp-vendeurs-admin.sql).
// Un vendeur activé reçoit ses commandes à prendre en charge sur WhatsApp ; réservé aux administrateurs côté base.

/** null = lecture impossible (module absent ou droits). */
export async function fetchSellerWhatsAppEnabled(shopId: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('admin_seller_whatsapp_flags');
  if (error || !Array.isArray(data)) return null;
  return (data as { shopId: string; enabled: boolean }[]).some((r) => r.shopId === shopId && r.enabled);
}

export async function setSellerWhatsAppEnabled(shopId: string, enabled: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.rpc('admin_set_seller_whatsapp', { p_shop_id: shopId, p_enabled: enabled });
  if (!error) return { ok: true };
  return { ok: false, error: error.code === 'P0001' ? error.message : 'Le réglage WhatsApp n’a pas pu être enregistré. Réessayez.' };
}

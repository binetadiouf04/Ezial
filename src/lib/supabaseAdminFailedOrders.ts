import { supabase } from './supabaseClient';
import { trackingLink } from './guestCheckoutCore';

// Commandes non payées : lien de paiement, paiement reçu hors du site, lien de suivi (docs/sql/lien-de-paiement.sql,
// docs/sql/paiement-recu-hors-site.sql). Tout est revérifié par la base, réservé à l'administration.
const message = (e: { code?: string; message: string }) => (e.code === 'P0001' ? e.message : 'Action impossible pour le moment. Réessayez.');

export async function createPaymentLink(orderId: string): Promise<{ link: string } | { error: string }> {
  const { data, error } = await supabase.rpc('admin_create_payment_link', { p_order_id: orderId });
  if (error) return { error: message(error) };
  return { link: trackingLink(String(data.orderNumber), String(data.trackingKey)) };
}

export async function recordManualPayment(orderId: string, method: 'wave' | 'orange_money', amount: number): Promise<{ link: string } | { error: string }> {
  const { data, error } = await supabase.rpc('admin_record_manual_payment', { p_order_id: orderId, p_method: method, p_amount: amount, p_note: null });
  if (error) return { error: message(error) };
  return { link: trackingLink(String(data.orderNumber), String(data.trackingKey)) };
}

export async function fetchAdminTrackingLink(orderId: string, orderNumber: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('admin_order_tracking_key', { p_order_id: orderId });
  return error || typeof data !== 'string' ? null : trackingLink(orderNumber, data);
}

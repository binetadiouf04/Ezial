import { supabase } from './supabaseClient';
import { reduceImageForUpload } from '@/utils/imageOptimize';
import { whatsappNumber } from './sellerContactCore';
import { giftPayload, parseGiftOrders, parseGiftProducts, type GiftDraft, type GiftKind, type GiftOrder, type GiftPerson, type GiftProduct } from './giftOrdersCore';

// Collabs et jeux concours (docs/sql/colis-offerts-admin.sql) : tout passe par des fonctions réservées à l'admin.
const RETRY = 'Vérifiez votre connexion et réessayez.';
const message = (e: { code?: string; message: string }) => (e.code === 'P0001' ? e.message : RETRY);
const run = async (fn: string, args: Record<string, unknown>): Promise<string | null> => {
  const { error } = await supabase.rpc(fn, args);
  return error ? message(error) : null;
};
const person = (p: GiftPerson): GiftPerson => { const n = whatsappNumber(p.phone); return { ...p, phone: n ? `+${n}` : p.phone.trim() }; };

export async function fetchGiftOrders(): Promise<GiftOrder[] | null> {
  const { data, error } = await supabase.rpc('admin_gift_orders');
  return error ? null : parseGiftOrders(data);
}
export async function searchGiftProducts(query: string): Promise<GiftProduct[] | null> {
  const { data, error } = await supabase.rpc('admin_gift_products', { p_query: query });
  return error ? null : parseGiftProducts(data);
}
/** `requestId` reste le même tant que le colis n'est pas créé : un double toucher n'en crée jamais deux. */
export async function createGift(requestId: string, kind: GiftKind, p: GiftPerson, items: readonly GiftDraft[]): Promise<{ id: string } | { error: string }> {
  const { data, error } = await supabase.rpc('admin_gift_create', { p_request_id: requestId, p_kind: kind, p_person: person(p), p_items: giftPayload(items) });
  return error || typeof data !== 'string' ? { error: error ? message(error) : RETRY } : { id: data };
}
export const updateGift = (id: string, kind: GiftKind, p: GiftPerson) => run('admin_gift_update', { p_order_id: id, p_kind: kind, p_person: person(p) });
export const addGiftItems = (id: string, items: readonly GiftDraft[]) => run('admin_gift_add_items', { p_order_id: id, p_items: giftPayload(items) });
export const removeGiftItem = (itemId: string) => run('admin_gift_remove_item', { p_item_id: itemId });
export const cancelGift = (id: string) => run('admin_gift_cancel', { p_order_id: id });

/** Photo d'un article pas sur le site : toujours réduite, rangée dans le dossier de l'admin. */
export async function uploadGiftPhoto(raw: File): Promise<{ path: string } | { error: string }> {
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user.id;
  if (!uid || !raw.type.startsWith('image/')) return { error: uid ? 'Choisissez une photo.' : RETRY };
  const file = await reduceImageForUpload(raw, 1000);
  const path = `${uid}/colis/${crypto.randomUUID()}.${file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'}`;
  const { error } = await supabase.storage.from('product-images').upload(path, file, { contentType: file.type });
  return error ? { error: 'Photo non envoyée. Réessayez.' } : { path };
}

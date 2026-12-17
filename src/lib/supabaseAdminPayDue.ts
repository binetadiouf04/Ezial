import { supabase } from './supabaseClient';

// « À payer » (administration) : ce que l'on doit aux vendeuses et paiement manuel (Wave ou Orange Money).
// La base impose tout (droits administrateur, aucun double versement) : docs/sql/paiement-manuel-vendeurs.sql.

export type PayProvider = 'wave' | 'orange_money';
export const PROVIDER_LABEL: Record<PayProvider, string> = { wave: 'Wave', orange_money: 'Orange Money' };

export interface OwedMethod { provider: PayProvider; phone: string; holder: string | null }
export interface OwedShop {
  shopId: string; name: string;
  available: number; scheduled: number; inProgress: number; total: number;
  methods: OwedMethod[];
}

/** Message lisible : la base renvoie déjà des phrases en français pour les refus métier. */
function readableError(message: string): string {
  return message && message.length < 220 && !/^(PGRST|permission denied|new row|duplicate key)/i.test(message)
    ? message : 'Opération impossible pour le moment. Réessayez.';
}

export async function fetchSellersOwed(): Promise<{ shops: OwedShop[] } | { error: string; missing?: boolean }> {
  const { data, error } = await supabase.rpc('admin_sellers_owed');
  if (error) {
    const missing = /Could not find the function|does not exist/i.test(error.message);
    return { error: missing ? 'Cet écran sera disponible après la mise à jour de la base.' : readableError(error.message), missing };
  }
  return { shops: (Array.isArray(data) ? data : []) as OwedShop[] };
}

export async function paySellerManually(shopId: string, provider: PayProvider, reference: string, note: string): Promise<{ amount: number } | { error: string }> {
  const { data, error } = await supabase.rpc('admin_pay_shop_manually', { p_shop: shopId, p_provider: provider, p_reference: reference, p_note: note || null });
  if (error) return { error: readableError(error.message) };
  return { amount: Number((data as { amount?: number } | null)?.amount ?? 0) };
}

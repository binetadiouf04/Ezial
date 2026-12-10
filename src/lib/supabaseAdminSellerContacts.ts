import { supabase } from './supabaseClient';
import { isRpcMissing } from './supabaseFeatureDetect';
import { payoutState, providerLabel, type PayoutState } from './sellerContactCore';

// Contact des vendeuses et état de leurs informations de paiement (Ezial
// Admin). Source principale : la fonction serveur admin_seller_contacts
// (docs/sql/admin-vendeuses-contact.sql, réservée aux administrateurs,
// numéros de versement masqués). Tant qu'elle n'est pas en production, repli
// sur la lecture admin déjà autorisée de seller_payout_methods (statut et
// fournisseur seulement, jamais le numéro) ; le téléphone vient alors de la
// boutique et l'e-mail n'est pas connu.

export interface SellerContact {
  shopPhone: string | null;
  ownerPhone: string | null;
  ownerEmail: string | null;
  payout: PayoutState;
  /** Moyens validés, ex. « Wave ···· 4567 » (repli : « Wave »). */
  payoutMethods: string | null;
}

/** null : état inconnu (erreur de lecture), l'interface n'affiche alors rien. */
export async function fetchSellerContacts(): Promise<Map<string, SellerContact> | null> {
  const { data, error } = await supabase.rpc('admin_seller_contacts');
  if (!error) {
    const map = new Map<string, SellerContact>();
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      map.set(r.shop_id as string, {
        shopPhone: (r.shop_phone as string | null) ?? null,
        ownerPhone: (r.owner_phone as string | null) ?? null,
        ownerEmail: (r.owner_email as string | null) ?? null,
        payout: r.payout_ok ? 'ok' : r.payout_pending ? 'pending' : 'missing',
        payoutMethods: (r.payout_methods as string | null) ?? null,
      });
    }
    return map;
  }
  if (!isRpcMissing(error)) return null;

  const { data: rows, error: readError } = await supabase
    .from('seller_payout_methods')
    .select('shop_id, provider, status')
    .in('status', ['approved', 'pending_review']);
  if (readError) return null;
  const byShop = new Map<string, { provider: string; status: string }[]>();
  for (const r of (rows ?? []) as { shop_id: string; provider: string; status: string }[]) {
    byShop.set(r.shop_id, [...(byShop.get(r.shop_id) ?? []), r]);
  }
  const map = new Map<string, SellerContact>();
  for (const [shopId, methods] of byShop) {
    const approved = methods.filter((m) => m.status === 'approved').map((m) => providerLabel(m.provider));
    map.set(shopId, { shopPhone: null, ownerPhone: null, ownerEmail: null, payout: payoutState(methods), payoutMethods: approved.join(', ') || null });
  }
  return map;
}

/** Contact d'une boutique absente de la carte : aucun moyen de paiement. */
export const NO_PAYOUT_CONTACT: SellerContact = { shopPhone: null, ownerPhone: null, ownerEmail: null, payout: 'missing', payoutMethods: null };

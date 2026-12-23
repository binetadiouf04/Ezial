import { supabase } from './supabaseClient';

// Autorisation « Ezial peut publier des produits pour ma boutique » : le vendeur la donne et la retire ; la base ne laisse un
// administrateur écrire dans la boutique que tant qu'elle est active (docs/sql/boutiques-delegation.sql).

/** Vendeur : l'autorisation est-elle active pour ma boutique ? (null si la lecture échoue) */
export async function fetchMyDelegation(): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('seller_admin_delegation');
  return error ? null : Boolean(data);
}

/** Vendeur : donne ou retire l'autorisation. */
export async function setMyDelegation(enabled: boolean): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('seller_set_admin_delegation', { p_enabled: enabled });
  return error ? { error: error.message } : {};
}

/** Admin : la boutique a-t-elle donné son autorisation ? (null si la lecture échoue) */
export async function adminHasDelegation(shopId: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('admin_has_delegation', { p_shop: shopId });
  return error ? null : Boolean(data);
}

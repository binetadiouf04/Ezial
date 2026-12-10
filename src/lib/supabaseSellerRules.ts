// Acceptation des règles de vente et d'hygiène (docs/sql/regles-vendeurs-acceptation.sql).
import { supabase } from './supabaseClient';
import { SELLER_RULES_VERSION } from '@/shared/sellerRules';
import { isSellerRulesRpcMissing, shouldShowSellerRules } from './sellerRulesCore';

/** Vrai seulement si la boutique doit encore accepter la version en vigueur. */
export async function sellerRulesPending(): Promise<boolean> {
  const { data, error } = await supabase.rpc('my_seller_rules_status');
  // Migration pas encore exécutée : la fenêtre reste masquée.
  if (error && isSellerRulesRpcMissing(error)) return false;
  return shouldShowSellerRules(data, error);
}

export async function acceptSellerRules(): Promise<{ error?: string }> {
  const { error } = await supabase.rpc('accept_seller_rules', { p_version: SELLER_RULES_VERSION });
  if (!error) return {};
  if (isSellerRulesRpcMissing(error)) return {};
  return { error: error.code === 'P0001' ? error.message : 'Enregistrement impossible. Vérifiez votre connexion et réessayez.' };
}
